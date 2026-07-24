const fs = require('fs');
const src = fs.readFileSync('js/tts.js', 'utf8');

const pushes = [...src.matchAll(/chunkBuffers\.push\(([^)]+)\)/g)];
console.log('chunkBuffers.push usages:');
pushes.forEach(m => console.log(' ', m[0]));

const daa = [...src.matchAll(/decodeAudioData\(([^)]+)\)/g)];
console.log('\ndecodeAudioData usages:');
daa.forEach(m => console.log(' ', m[0]));

const slices = [...src.matchAll(/\.slice\(0\)/g)];
console.log('\n.slice(0) usages (should be zero):');
slices.forEach(m => console.log(' ', m[0]));
