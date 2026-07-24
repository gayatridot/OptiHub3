import { readFileSync } from 'fs';
const src = readFileSync('.bob/tmp/vits-dist.js', 'utf8');

// Print a larger window around key patterns
function show(label, pattern, winBefore = 100, winAfter = 600) {
    let idx = 0;
    while (true) {
        const i = src.indexOf(pattern, idx);
        if (i === -1) break;
        const snippet = src.slice(Math.max(0, i - winBefore), i + winAfter);
        console.log(`\n========= [${label}] at col ${i} =========`);
        console.log(snippet);
        idx = i + 1;
        if (idx > src.length - 1) break;
    }
}

// How does `stored` work — what does it check?
show('stored-fn', 'async function L(');
show('stored-fn2', 'async function F(');

// The full download implementation
show('download-impl', 'async function I(');

// The predict implementation start
show('predict-impl', 'async function N(');

// What `stored` actually reads
show('getFileHandle-read', 'getFileHandle(a,');
show('getFileHandle-read2', "getFileHandle(n,");

// The HF_BASE value
show('HF_BASE-val', "const u =");

// PATH_MAP content
show('PATH_MAP-val', "const c =");
