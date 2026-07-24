const fs = require('fs');
const src = fs.readFileSync('js/tts-worker.js', 'utf8');

// 1. All three worker-scope maps present
['initialisedVoices', 'downloadPromises', 'progressRelays'].forEach(name => {
    const present = src.includes(`const ${name}`);
    console.log(`${present ? 'OK' : 'MISSING'} - worker-scope: ${name}`);
});

// 2. ensureDownloaded uses tts.stored()
console.log(`${src.includes('tts.stored()') ? 'OK' : 'MISSING'} - tts.stored() OPFS check`);

// 3. Relay wrapper pattern present
console.log(`${src.includes('progressRelays.get(voiceId)') ? 'OK' : 'MISSING'} - progressRelays callback relay`);

// 4. preload action handled
console.log(`${src.includes('action === "preload"') ? 'OK' : 'MISSING'} - preload action handler`);

// 5. ORT SIMD + threads config
console.log(`${src.includes('self.ort?.env?.wasm') ? 'OK' : 'MISSING'} - ORT WASM config guard`);
console.log(`${src.includes('env.wasm.simd = true') ? 'OK' : 'MISSING'} - ORT SIMD enabled`);
console.log(`${src.includes('navigator.hardwareConcurrency || 4') ? 'OK' : 'MISSING'} - ORT numThreads`);

// 6. tts.js: preload postMessage present
const ttsSrc = fs.readFileSync('js/tts.js', 'utf8');
console.log(`${ttsSrc.includes('action: "preload"') ? 'OK' : 'MISSING'} - tts.js preload postMessage`);
console.log(`${ttsSrc.includes('voiceKey: "en-female"') ? 'OK' : 'MISSING'} - tts.js preload voiceKey`);

// 7. No data.buffer in Blob constructors
const blobBugs = (src.match(/new Blob\(\[.*?\.buffer\]/g) || []);
console.log(`${blobBugs.length === 0 ? 'OK' : 'FAIL'} - no data.buffer Blob patterns`);
