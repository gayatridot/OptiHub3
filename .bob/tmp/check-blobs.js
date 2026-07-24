const fs = require('fs');
const files = [
  'js/tts.js',
  'js/tts-worker.js',
  'js/merge.js',
  'js/compressor.js',
  'ffmpeg-worker/worker.js',
];
let allOk = true;
files.forEach(f => {
  const src = fs.readFileSync(f, 'utf8');
  const hits = src.match(/new Blob\(\[.*?\.buffer\]/g) || [];
  if (hits.length) {
    console.error('FAIL', f, hits);
    allOk = false;
  } else {
    console.log('OK  ', f);
  }
});
if (allOk) console.log('\nAll clear — no data.buffer Blob patterns found.');
else process.exit(1);
