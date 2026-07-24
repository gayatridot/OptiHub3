// Deep probe: extract the actual un-minified logic from the vits-web ESM bundle
const CDN = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/vits-web@1.0.3';

async function run() {
    // Get the real bundle (not the +esm re-export shim)
    const src = await fetch(`${CDN}/dist/vits-web.js`).then(r => r.text());
    console.log('dist bundle size (chars):', src.length);

    // Look for the download function implementation
    // Find where "download" is defined
    let idx = src.indexOf('async function');
    while (idx !== -1) {
        const snippet = src.slice(idx, idx + 200);
        if (snippet.includes('download') || snippet.includes('opfs') || snippet.includes('OPFS') ||
            snippet.includes('cache') || snippet.includes('Cache') || snippet.includes('indexedDB') ||
            snippet.includes('IDBKeyRange') || snippet.includes('ArrayBuffer')) {
            console.log('\n---', idx, '---');
            console.log(snippet);
        }
        idx = src.indexOf('async function', idx + 1);
        if (idx > 50000) break; // don't scan forever
    }

    // Find HF_BASE and ONNX_BASE constants
    ['HF_BASE','ONNX_BASE','WASM_BASE','PATH_MAP','opfs','OPFS','getDirectory',
     'createWritable','FileSystemFileHandle'].forEach(k => {
        const i = src.indexOf(k);
        if (i !== -1) console.log(`\n${k} @${i}:`, src.slice(Math.max(0,i-30), i+120));
    });
}
run().catch(console.error);
