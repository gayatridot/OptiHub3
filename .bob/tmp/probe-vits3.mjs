// Fetch the actual minified dist bundle and extract the caching logic
// Note: requires network access to cdn.jsdelivr.net
import { readFileSync, writeFileSync } from 'fs';

const CDN = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/vits-web@1.0.3/dist/vits-web.js';

async function run() {
    let src;
    try {
        const r = await fetch(CDN);
        src = await r.text();
        writeFileSync('.bob/tmp/vits-dist.js', src);
        console.log('Fetched and saved:', src.length, 'chars');
    } catch (e) {
        console.log('Network unavailable, reading cached file if it exists');
        try { src = readFileSync('.bob/tmp/vits-dist.js', 'utf8'); }
        catch (_) { console.error('No cached file'); process.exit(1); }
    }

    // Find OPFS / CacheStorage / IDB references
    const patterns = [
        'getDirectory', 'createWritable', 'FileSystemFileHandle',
        'caches.open', 'CacheStorage', 'Cache.prototype',
        'indexedDB', 'IDBKeyRange', 'openDB',
        'opfs', 'OPFS',
        'arrayBuffer', 'ArrayBuffer',
        'HF_BASE', 'ONNX_BASE', 'PATH_MAP',
        'navigator.storage',
        'download', 'fetch',
    ];
    
    for (const p of patterns) {
        const idx = src.indexOf(p);
        if (idx !== -1) {
            const snippet = src.slice(Math.max(0, idx - 60), idx + 160).replace(/\n/g, ' ');
            console.log(`\n[${p}] @${idx}:\n  ...${snippet}...`);
        }
    }
}
run().catch(console.error);
