// Times the heavy generators in Node.
import { build } from 'vite';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
await build({ configFile: false, logLevel: 'error', build: { ssr: 'dev/tree-test.ts', outDir: '.tmp/gt', emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'gt.mjs' } } } });
const m = await import(pathToFileURL(path.resolve('.tmp/gt/gt.mjs')).href + '?' + Date.now());
const time = (n, f) => { const t = performance.now(), r = f(); console.log(n, Math.round(performance.now() - t), 'ms'); return r; };
const what = process.argv[2] ?? 'tree';
if (what === 'tree') {
  const t = time('old tree', () => m.buildOldTree());
  console.log('bark tris', t.bark.idx.length / 3, 'leaves', t.leaves.count, 'nan', t.bark.pos.some(Number.isNaN), t.leaves.q.some(Number.isNaN));
  let y = [1e9, -1e9]; for (let i = 0; i < t.leaves.count; i++) { y[0] = Math.min(y[0], t.leaves.a[i * 4 + 1]); y[1] = Math.max(y[1], t.leaves.a[i * 4 + 1]); }
  let ao = 0; for (let i = 0; i < t.leaves.count; i++) ao += t.leaves.b[i * 4]; console.log('leaf height', y.map((v) => v.toFixed(2)), 'mean sky', (ao / t.leaves.count).toFixed(2));
  const s = time('shrub', () => m.buildShrub({ seed: 1 })); console.log('shrub tris', s.bark.idx.length / 3, 'leaves', s.leaves.count);
}
if (what === 'rock') for (const k of [0, 14, 18]) { const r = time('rock ' + k, () => m.buildRock({ ...m.ROCKS[k], groundY: 0 })); console.log('  verts', r.ao.length, 'tris', r.idx.length / 3); }
