// Bakes the ground in Node and writes a shaded relief map, for checking the layout quickly.
import { build } from 'vite';
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

mkdirSync('.tmp', { recursive: true });
await build({ configFile: false, logLevel: 'error', build: { ssr: 'dev/map-entry.ts', outDir: '.tmp/hf', emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'hf.mjs' } } } });
const m = await import(pathToFileURL(path.resolve('.tmp/hf/hf.mjs')).href + '?' + Date.now());
const S = 640, V = 64; // near map: 64 m across
const mask = m.maskRows(0, 1024);
const png = (f, name, W, Hh) => {
  const buf = Buffer.alloc(Hh * (W * 3 + 1));
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) { const c = f(i, j), q = j * (W * 3 + 1) + 1 + i * 3; for (let e = 0; e < 3; e++) buf[q + e] = Math.max(0, Math.min(255, c[e])); }
  const T = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const chunk = (t, b) => { const L = Buffer.alloc(4); L.writeUInt32BE(b.length); const td = Buffer.concat([Buffer.from(t), b]); let c = 0xffffffff; for (const v of td) c = T[(c ^ v) & 255] ^ (c >>> 8); const C = Buffer.alloc(4); C.writeUInt32BE((c ^ 0xffffffff) >>> 0); return Buffer.concat([L, td, C]); };
  const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(Hh, 4); h.set([8, 2, 0, 0, 0], 8);
  writeFileSync(name, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(buf)), chunk('IEND', Buffer.alloc(0))]));
};
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
png((i, j) => {
  const x = (i / S - 0.5) * V, z = (j / S - 0.5) * V, e = 0.06, h = m.detailed(x, z);
  const gx = (m.detailed(x + e, z) - h) / e, gz = (m.detailed(x, z + e) - h) / e, l = 1 / Math.hypot(gx, gz, 1);
  const sh = Math.max(0, (-gx * -0.75 + -gz * 0.2 + 0.6) * l);
  const k = (Math.floor((z / 128 + 0.5) * 1024) * 1024 + Math.floor((x / 128 + 0.5) * 1024)) * 4, A = mask.a, B = mask.b;
  let c = [150, 120, 90];
  c = mix(c, [92, 118, 56], B[k] / 255); c = mix(c, [232, 214, 178], (A[k] / 255) * (1 - B[k] / 300)); c = mix(c, [140, 138, 132], A[k + 2] / 255);
  c = mix(c, [120, 84, 52], B[k + 2] / 255); c = mix(c, [200, 176, 136], (A[k + 1] / 255) * 0.7); c = mix(c, [70, 58, 36], (A[k + 3] / 255) * 0.8);
  if (h < 0) c = mix(c, [40, 150, 165], Math.min(0.92, 0.35 - h * 0.35));
  for (const r of m.ROCKS) { const q = Math.hypot(x - r.x, z - r.z) / r.r; if (q < 1) c = [105 - 30 * q, 98 - 28 * q, 90 - 26 * q]; }
  const g = Math.abs(((x + 1000) % 10) - 0) < 0.05 || Math.abs(((z + 1000) % 10) - 0) < 0.05 ? 0.8 : 1;
  if (Math.floor(h / 0.25) !== Math.floor(m.detailed(x + e, z) / 0.25)) c = c.map((v) => v * 0.86);
  if (Math.abs(m.hutDist(x, z)) < 0.08) c = [255, 60, 30];
  return c.map((v) => v * (0.35 + 0.85 * sh) * g);
}, '.tmp/map.png', S, S);
const F = 600;
png((i, j) => {
  const x = (i / F - 0.5) * 1536, z = (j / F - 0.5) * 1536, e = 3, h = m.baseHeight(x, z, false);
  const gx = (m.baseHeight(x + e, z, false) - h) / e, gz = (m.baseHeight(x, z + e, false) - h) / e, l = 1 / Math.hypot(gx, gz, 1), sh = Math.max(0, (gx * 0.75 - gz * 0.2 + 0.6) * l);
  const c = h < 0 ? mix([90, 180, 190], [20, 60, 110], Math.min(1, -h / 8)) : mix([110, 130, 70], [150, 140, 110], Math.min(1, h / 50));
  return c.map((v) => v * (h < 0 ? 1 : 0.35 + 0.85 * sh));
}, '.tmp/far.png', F, F);
const g = (x, z) => m.detailed(x, z).toFixed(2);
console.log('hut', g(8.6, -11), 'porch front', g(2.6, -11), 'jetty start', g(-1.4, -10.7), 'jetty end', g(-16.2, -9.3), 'boat', g(-12.6, -7.35), 'tree', g(1.6, 16.6), 'camera', g(10, 19), 'E edge', g(24, 0), g(40, 0), 'offshore', g(-30, 0), g(-48, 0));
