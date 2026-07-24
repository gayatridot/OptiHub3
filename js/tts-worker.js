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

// ── Feature 3: In-memory session reuse ───────────────────────────────────────
// Track which voice has already been fully downloaded + initialised so that a
// second generate request for the same voice skips tts.download() entirely.
// The vits-web library already caches the InferenceSession internally; this
// tracker lets us also skip the OPFS read + session-create overhead on repeat
// calls within the same worker lifetime.
const initialisedVoices = new Set();

// ── Feature 1: Single shared download promise per voice ──────────────────────
// Both "preload" and "generate" await this map entry so they never issue two
// concurrent fetches of the same 60 MB file.  A new Promise is stored on first
// request; every subsequent caller (preload or generate) awaits the same one.
const downloadPromises = new Map();

// Active progress relay: when generate fires while preload is mid-flight, we
// swap in generate's progress callback so the UI reflects download state.
const progressRelays = new Map();

/**
 * Ensure voiceId is in OPFS.  Called by both "preload" and "generate".
 * tts.download() is called only once per voice per worker lifetime; all
 * subsequent callers await the same Promise returned by the first call.
 * The progress relay map lets generate override the preload's silent callback
 * so the user sees download progress even when preload started first.
 *
 * @param {string}   voiceId      - Piper voice identifier
 * @param {Function} [onProgress] - optional ({ loaded, total }) → void
 */
async function ensureDownloaded(voiceId, onProgress) {
    if (initialisedVoices.has(voiceId)) return; // already warm — skip entirely

    if (!downloadPromises.has(voiceId)) {
        // First caller (preload or generate): start the fetch and store the
        // promise.  The progress callback is wrapped via the relay so that a
        // later generate call can replace it mid-flight.
        progressRelays.set(voiceId, onProgress || null);
        const promise = tts.download(voiceId, (evt) => {
            const cb = progressRelays.get(voiceId);
            if (cb) cb(evt);
        });
        downloadPromises.set(voiceId, promise);
    } else if (onProgress) {
        // Download already started: swap in the new callback so generate's
        // progress messages start flowing through immediately.
        progressRelays.set(voiceId, onProgress);
    }

    // All callers await the shared promise.
    await downloadPromises.get(voiceId);
}

self.onmessage = async (e) => {
    const { action, text, voiceKey } = e.data;

    // ── Feature 1: silent background preload ─────────────────────────────────
    // The main thread posts { action: "preload" } right after spawning the worker
    // so the 60 MB ONNX model downloads into OPFS while the user types.
    // No progress messages are sent here — this must stay invisible to the UI.
    if (action === "preload") {
        const voiceId = VOICE_MAP[voiceKey] ?? DEFAULT_VOICE;
        try {
            await ensureDownloaded(voiceId);
            // Mark fully initialised — generate can skip the download phase.
            initialisedVoices.add(voiceId);
        } catch (_) {
            // Silent failure: the generate path will retry with user feedback.
        }
        return;
    }

    if (action !== "generate") return;

    try {
        const voiceId = VOICE_MAP[voiceKey] ?? DEFAULT_VOICE;

        // ── Phase 1: download model to OPFS (or attach to in-progress preload) ──
        // If preload already ran (or is still running), ensureDownloaded() attaches
        // to the existing promise — no second network request is issued.
        // If preload is already complete, initialisedVoices.has() returns early.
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
            // Model already in OPFS — skip download phase, jump straight to synthesis.
            self.postMessage({ status: "loading", progress: 69, message: "Voice model ready." });
        }

        // ── Phase 2: ONNX session init (CPU-bound, causes the apparent freeze) ──
        // After download, tts.predict() calls InferenceSession.create(60 MB buffer)
        // which parses the ONNX graph and allocates weight tensors in WASM memory.
        // This is synchronous CPU work — ~5–30 s on Vercel's sandboxed V8.
        // We post an explicit message so the user sees "Initialising…" rather than
        // a frozen progress bar.  On repeat calls the session is already hot so
        // this phase resolves in milliseconds.
        self.postMessage({
            status:   "loading",
            progress: 70,
            message:  "Initialising ONNX session (this may take 10–20s on first run)…",
        });

        // ── Feature 2: ONNX WASM multithreading & SIMD ───────────────────────
        // onnxruntime-web exposes self.ort after its first import (which happens
        // inside tts.predict).  We configure it here — just before the first
        // predict call — so the settings take effect for every subsequent session.
        // Optional-chaining makes this a safe no-op if ORT hasn't loaded yet.
        if (self.ort?.env?.wasm) {
            self.ort.env.wasm.numThreads = Math.max(1, (navigator.hardwareConcurrency || 4) - 1);
            self.ort.env.wasm.simd = true;
        }

        // ── Phase 3: split text into sentences and synthesise ────────────────
        // Split on sentence-ending punctuation only (.!?\n) — not commas.
        // Splitting on commas produces many tiny 1–3 word fragments; each calls
        // predict() which runs a full ONNX inference pass. Keeping natural
        // sentence boundaries reduces total inference calls and avoids clipped
        // words at fragment boundaries.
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

            // Feature 3: vits-web reuses its InferenceSession across calls for the
            // same voiceId.  The ensureDownloaded guard above ensures the model is
            // in OPFS so predict() never blocks on a download mid-synthesis.
            const wavBlob   = await tts.predict({ text: sentence, voiceId });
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
