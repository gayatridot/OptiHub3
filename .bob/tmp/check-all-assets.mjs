// Measure every asset tts.predict() needs on first call
const assets = {
    // 1. piper-wasm JS+WASM+DATA (phonemizer)
    'piper_phonemize.js':   'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.js',
    'piper_phonemize.wasm': 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm',
    'piper_phonemize.data': 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data',
    // 2. piper-DeOu3H9E.js (wrapper loaded by vits-web relative import)
    'piper-DeOu3H9E.js':    'https://cdn.jsdelivr.net/npm/@diffusionstudio/vits-web@1.0.3/dist/piper-DeOu3H9E.js',
    // 3. onnxruntime-web ESM (importmap target)
    'ort.min.js':           'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/esm/ort.min.js',
    'ort-wasm.wasm':        'https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/ort-wasm.wasm',
    'ort-wasm-simd.wasm':   'https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/ort-wasm-simd.wasm',
    'ort-wasm-simd-threaded.wasm': 'https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/ort-wasm-simd-threaded.wasm',
    // 4. Voice model (ONNX) + config JSON
    'en_US-lessac-low.onnx':'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_US/lessac/low/en_US-lessac-low.onnx',
    'en_US-lessac-low.json':'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_US/lessac/low/en_US-lessac-low.onnx.json',
};
for (const [name, url] of Object.entries(assets)) {
    try {
        const r = await fetch(url, { method: 'HEAD' });
        const bytes = parseInt(r.headers.get('content-length') || '0');
        const mb = (bytes/1_048_576).toFixed(2);
        console.log(r.status, `${mb}MB`.padStart(9), name);
    } catch(e) { console.log('ERR', name); }
}
