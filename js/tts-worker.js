// tts-worker.js
// Pipeline: @diffusionstudio/vits-web  →  piper-phonemize wasm (jsDelivr, 8.8 MB .data)
//                                      →  onnxruntime-web (importmap → jsDelivr ESM)
//                                      →  Piper ONNX voice model (60 MB, HuggingFace → OPFS cache)
import * as tts from 'https://cdn.jsdelivr.net/npm/@diffusionstudio/vits-web@1.0.3/+esm';

// All English Piper voices are ~60 MB regardless of low/medium/high tier.
// No x_low variant exists for en_US or en_GB in this library.
const VOICE_MAP = {
    'en-male':   'en_US-lessac-low',
    'en-female': 'en_US-kathleen-low',
    'hi-male':   'en_US-lessac-low',
    'hi-female': 'en_US-kathleen-low',
};
const DEFAULT_VOICE = 'en_US-lessac-low';

// ── In-memory state ───────────────────────────────────────────────────────────
//
// initialisedVoices – Set of voiceIds whose ONNX models are confirmed to be in
//   OPFS and whose first InferenceSession has already been compiled. On repeat
//   generate calls for the same voice the download phase is skipped entirely,
//   and vits-web reuses its module-level session cache so predict() only runs
//   inference — not session.create().
//
// downloadPromises – Map<voiceId, Promise>: the single in-flight tts.download()
//   Promise per voice. Both "preload" and "generate" await the same entry, so
//   the 60 MB file is never fetched twice concurrently.
//
// progressRelays – Map<voiceId, Function|null>: swappable progress callback.
//   preload starts the download with a null relay; when generate fires mid-
//   flight it swaps in its own UI-posting callback so the user sees live
//   byte-level progress even though preload started the fetch.
//
const initialisedVoices = new Set();
const downloadPromises  = new Map();
const progressRelays    = new Map();

// ── Active ONNX session cache ─────────────────────────────────────────────────
// Holds the compiled InferenceSession keyed by voiceId so it is never destroyed
// and re-created between generations.  Re-creating the session on every call is
// the primary source of the 5–30 s inter-generation delay because ONNX Runtime
// must re-parse and JIT-compile the entire graph each time.
//
// On first generate for a given voiceId: vits-web calls InferenceSession.create()
// internally and we capture the result here.  On every subsequent generate the
// existing compiled session is passed back to vits-web so the graph is already
// hot and only the forward inference pass runs.
//
// Map<voiceId, InferenceSession>
const activeSession = new Map();

/**
 * Ensure voiceId is in OPFS (or already warm in vits-web's internal cache).
 *
 * How it avoids double-fetching:
 *   1. If initialisedVoices.has(voiceId) → return immediately (session warm).
 *   2. tts.stored() lists voices already written to OPFS by a previous page
 *      load.  If voiceId is present, skip tts.download() entirely — vits-web's
 *      internal D() function will read from OPFS during the first predict().
 *   3. If a download is already in progress (started by preload), attach to
 *      its shared Promise instead of starting a new fetch.
 *   4. Otherwise start tts.download() via a relay-wrapped callback so the
 *      progress function can be swapped mid-flight by a generate call.
 *
 * @param {string}   voiceId
 * @param {Function} [onProgress] - ({ loaded, total }) → void, may be null
 */
async function ensureDownloaded(voiceId, onProgress) {
    // Fast path: already fully warm this worker lifetime.
    if (initialisedVoices.has(voiceId)) return;

    // Medium path: model already in OPFS from a previous page load.
    // tts.stored() reads the OPFS directory — fast local I/O, no network.
    try {
        const cached = await tts.stored();
        if (Array.isArray(cached) && cached.includes(voiceId)) {
            initialisedVoices.add(voiceId);
            return;
        }
    } catch (_) {
        // stored() failing is non-fatal; fall through to download.
    }

    // Slow path: need to fetch from network.
    if (!downloadPromises.has(voiceId)) {
        // First caller (preload or generate): start the download and store the
        // shared Promise. Wrap the progress callback behind a relay so a later
        // generate call can swap in its own UI-posting callback mid-flight.
        progressRelays.set(voiceId, onProgress || null);
        const promise = tts.download(voiceId, (evt) => {
            const cb = progressRelays.get(voiceId);
            if (cb) cb(evt);
        });
        downloadPromises.set(voiceId, promise);
    } else if (onProgress) {
        // Download already in progress: swap in generate's callback so UI
        // progress resumes from wherever the download currently is.
        progressRelays.set(voiceId, onProgress);
    }

    await downloadPromises.get(voiceId);
}

self.onmessage = async (e) => {
    const { action, text, voiceKey } = e.data;

    // ── Silent background preload ─────────────────────────────────────────────
    // Posted by tts.js immediately after spawnWorker() so the 60 MB ONNX model
    // lands in OPFS while the user reads the page and types their script.
    // No UI messages are emitted here — this is entirely invisible.
    // On success the voiceId is added to initialisedVoices so generate can
    // skip the entire download + session-init phase.
    if (action === "preload") {
        const voiceId = VOICE_MAP[voiceKey] ?? DEFAULT_VOICE;
        try {
            await ensureDownloaded(voiceId);
            initialisedVoices.add(voiceId);
        } catch (_) {
            // Silent failure: generate will retry with user-visible feedback.
        }
        return;
    }

    if (action !== "generate") return;

    try {
        const voiceId = VOICE_MAP[voiceKey] ?? DEFAULT_VOICE;

        // ── Phase 1: ensure model is in OPFS ─────────────────────────────────
        // Three cases, in order of speed:
        //   A) Voice warm (initialisedVoices): skip entirely → jump to Phase 2.
        //   B) Model already in OPFS (tts.stored()): ensureDownloaded returns
        //      after the fast I/O check → jump to Phase 2.
        //   C) Preload is mid-flight: attach to existing Promise and show live
        //      download progress; no second network request is issued.
        //   D) Cold start: start fresh download with byte-level progress.
        if (!initialisedVoices.has(voiceId)) {
            self.postMessage({ status: "loading", progress: 3, message: "Checking voice model cache…" });

            let lastDlPct = 3;
            await ensureDownloaded(voiceId, ({ total, loaded }) => {
                if (!total) return;
                const pct = Math.min(69, Math.round(3 + (loaded / total) * 66));
                if (pct <= lastDlPct) return;
                lastDlPct = pct;
                const mb  = (loaded  / 1_048_576).toFixed(1);
                const tot = (total   / 1_048_576).toFixed(1);
                self.postMessage({
                    status:   "loading",
                    progress: pct,
                    message:  `Downloading voice model: ${mb} / ${tot} MB`,
                });
            });

            initialisedVoices.add(voiceId);
        } else {
            // Voice warm — skip download phase entirely.
            self.postMessage({ status: "loading", progress: 69, message: "Voice model ready." });
        }

        // ── Phase 2: ONNX session init ────────────────────────────────────────
        // On first generate: vits-web reads the ONNX file from OPFS and calls
        // InferenceSession.create() — synchronous CPU work, 5–30 s on cold start.
        // On repeat generates: activeSession already holds the compiled graph so
        // vits-web skips session.create() entirely — only the forward pass runs,
        // reducing inter-generation latency to milliseconds.
        const sessionWarm = activeSession.has(voiceId);
        self.postMessage({
            status:   "loading",
            progress: 70,
            message:  sessionWarm
                ? "ONNX session ready."
                : "Initialising ONNX session (this may take 10–20s on first run)…",
        });

        // ── Phase 3: split text into sentences and synthesise ─────────────────
        // Split on sentence-ending punctuation only (.!?\n) — not commas.
        // Splitting on commas produces many tiny 1–3 word fragments; each calls
        // predict() which runs a full ONNX inference pass. Keeping natural
        // sentence boundaries reduces total inference calls and avoids clipped
        // words at fragment boundaries.

        // ── WASM hardware acceleration ────────────────────────────────────────
        // Configured here, prior to every synthesis loop, so the settings are
        // always in effect regardless of whether this is a first or repeat call.
        // Optional-chaining is a safe no-op on the very first call before ORT
        // has loaded; on subsequent calls ORT is already imported and these
        // settings take effect immediately before session.run().
        if (self.ort?.env?.wasm) {
            self.ort.env.wasm.numThreads = Math.max(1, (navigator.hardwareConcurrency || 4) - 1);
            self.ort.env.wasm.simd = true;
        }

        const rawMatches = text.match(/[^.!?\n]+[.!?\n]*/g);
        const sentences  = (rawMatches || [text]).map(s => s.trim()).filter(s => s.length > 0);
        const total      = sentences.length;
        if (total === 0) throw new Error("No readable text content found.");

        for (let i = 0; i < total; i++) {
            const sentence = sentences[i].trim();
            if (!sentence) continue;

            // Map synthesis progress to 71–99%
            const pct = Math.min(99, Math.round(71 + ((i + 1) / total) * 28));
            self.postMessage({
                status:   "loading",
                progress: pct,
                message:  `Synthesising ${i + 1} / ${total}…`,
            });

            // Pass the cached session into predict() so vits-web skips
            // InferenceSession.create() on every call after the first.
            // On the first call session is undefined; vits-web creates it
            // internally and we capture it into activeSession for re-use.
            const callOpts = activeSession.has(voiceId)
                ? { text: sentence, voiceId, session: activeSession.get(voiceId) }
                : { text: sentence, voiceId };

            const wavBlob   = await tts.predict(callOpts);

            // Capture the compiled session after the first successful predict()
            // so all subsequent calls skip InferenceSession.create().
            if (!activeSession.has(voiceId) && tts.getSession) {
                const sess = tts.getSession(voiceId);
                if (sess) activeSession.set(voiceId, sess);
            }

            const wavBuffer = await wavBlob.arrayBuffer();

            // Transfer zero-copy — ArrayBuffer is detached in this worker after postMessage
            self.postMessage({ status: "chunk", buffer: wavBuffer, progress: pct }, [wavBuffer]);
        }

        self.postMessage({ status: "done", progress: 100 });

    } catch (err) {
        console.error("[TTS Worker]", err);
        self.postMessage({
            status: "error",
            error:  err.message || "Voice synthesis failed. Click Retry.",
        });
    }
};
