// Bakes the heightfield in Node and writes a shaded relief map, for checking the layout quickly.
import { build } from 'vite';
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

mkdirSync('.tmp', { recursive: true });
await build({ configFile: false, logLevel: 'error', build: { ssr: 'src/world/heightfield.ts', outDir: '.tmp/hf', emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'hf.mjs' } } } });
const m = await import(pathToFileURL(path.resolve('.tmp/hf/hf.mjs')).href + '?' + Date.now());
const t0 = performance.now();
const d = m.finishHeightfield(m.shapeRows(0, 2048));
console.log('build ms', Math.round(performance.now() - t0));
const N = 2048, S = 1024, px = 640 / N;
const buf = Buffer.alloc(S * (S * 3 + 1));
let mn = 1e9, mx = -1e9, land = 0;
for (const v of d.h) { mn = Math.min(mn, v); mx = Math.max(mx, v); if (v > 0) land++; }
console.log('height', mn.toFixed(2), mx.toFixed(2), 'land m2', Math.round(land * px * px));
for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
  const x = Math.min(N - 2, i * 2 + 1), y = Math.min(N - 2, j * 2 + 1), o = y * N + x, h = d.h[o];
  const gx = (d.h[o + 1] - d.h[o - 1]) / (2 * px), gy = (d.h[Math.min(o + N, N * N - 1)] - d.h[Math.max(o - N, 0)]) / (2 * px);
  const l = 1 / Math.hypot(gx, gy, 1), sh = Math.max(0, (gx * 0.6 + gy * 0.45 + 0.66) * l);
  const k = (Math.floor(y / 2) * 1024 + Math.floor(x / 2)) * 4;
  const A = d.maskA, B = d.maskB;
  let c;
  if (h < 0) { const t = Math.min(1, -h / 9); c = [70 - 60 * t, 190 - 120 * t, 200 - 60 * t]; }
  else {
    c = [150, 140, 120];
    const mixc = (e, w) => { c = c.map((v, q) => v + (e[q] - v) * w); };
    mixc([96, 128, 58], B[k] / 255); mixc([48, 74, 34], A[k + 1] / 255 * 0.8); mixc([235, 222, 190], A[k] / 255); mixc([150, 112, 74], A[k + 2] / 255); mixc([110, 120, 125], A[k + 3] / 255); mixc([88, 82, 78], B[k + 3] / 255);
    if (Math.floor(h / 5) !== Math.floor(d.h[Math.min(o + 2, N * N - 1)] / 5) || Math.floor(h / 5) !== Math.floor(d.h[Math.min(o + 2 * N, N * N - 1)] / 5)) c = c.map((v) => v * 0.72);
  }
  const s = h < 0 ? 0.75 + 0.25 * sh : 0.25 + 0.95 * sh;
  const q = j * (S * 3 + 1) + 1 + i * 3;
  for (let e = 0; e < 3; e++) buf[q + e] = Math.max(0, Math.min(255, c[e] * s));
}
const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const chunk = (t, b) => { const L = Buffer.alloc(4); L.writeUInt32BE(b.length); const td = Buffer.concat([Buffer.from(t), b]); let c = 0xffffffff; for (const v of td) c = crcT[(c ^ v) & 255] ^ (c >>> 8); const C = Buffer.alloc(4); C.writeUInt32BE((c ^ 0xffffffff) >>> 0); return Buffer.concat([L, td, C]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr.set([8, 2, 0, 0, 0], 8);
writeFileSync('.tmp/map.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(buf)), chunk('IEND', Buffer.alloc(0))]));
const g = (x, z) => m.sampleGrid(d.h, N, x, z).toFixed(1);
console.log('oak', g(-88, -28), 'arch', g(9, 121), 'lip', g(13.3, 11.1), 'above lip', g(8, 4), 'pool', g(25.2, 17.2), 'pool rim E', g(41, 20), 'beach', g(78, 62), g(66, 74), g(52, 74), 'S head', g(138, 173), 'cove', g(110, 70), g(140, 70), g(180, 70));
console.log('streamUp y', d.streamUp.filter((_, i) => i % 12 === 0).map((p) => p.y.toFixed(1)).join(' '), '| down', d.streamDown.filter((_, i) => i % 8 === 0).map((p) => p.y.toFixed(2)).join(' '));
