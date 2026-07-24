// Probe vits-web ESM to understand what APIs it actually exports
const CDN = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/vits-web@1.0.3';

async function run() {
    // 1. package.json
    const pkg = await fetch(`${CDN}/package.json`).then(r => r.json());
    console.log('main:', pkg.main);
    console.log('module:', pkg.module);
    console.log('exports keys:', Object.keys(pkg.exports || {}));

    // 2. ESM bundle — look at exported symbols
    const src = await fetch(`${CDN}/+esm`).then(r => r.text());
    console.log('\n--- ESM bundle size (chars):', src.length);

    const exportedFunctions = [...src.matchAll(/export\s*\{\s*([\w\s,]+)\s*\}/g)]
        .flatMap(m => m[1].split(',').map(s => s.trim()));
    const namedExports = [...src.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m => m[1]);
    const exportedClasses = [...src.matchAll(/export\s+class\s+(\w+)/g)].map(m => m[1]);

    console.log('named function exports:', namedExports);
    console.log('class exports:', exportedClasses);
    console.log('re-export blocks:', exportedFunctions.slice(0, 30));

    // 3. Check for specific APIs
    const apis = ['download', 'predict', 'load', 'VitsWeb', 'PiperTTS', 'init',
                  'fromBuffer', 'fromArrayBuffer', 'modelBuffer', 'ArrayBuffer',
                  'cacheStorage', 'Cache', 'opfs', 'IDBFactory', 'indexedDB'];
    console.log('\nAPI presence:');
    apis.forEach(name => {
        const idx = src.indexOf(name);
        if (idx !== -1) {
            console.log(`  ${name}: YES (first occurrence ~col ${idx})`);
        }
    });
}
run().catch(console.error);
