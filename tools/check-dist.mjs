// Serves dist/ as plain files under a sub-path and visits it like a newcomer: cold load, walk in, warm reload.
//   node tools/check-dist.mjs [--q=preview] [--webgl]
import http from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
const flags = new Set(process.argv.slice(2)), TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer(async (q, r) => { const p = decodeURIComponent(q.url.split('?')[0]).replace(/^\/drift\//, '') || 'index.html'; try { const b = await readFile(path.join('dist', p)); r.writeHead(200, { 'content-type': TYPES[path.extname(p)] ?? 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise((ok) => server.listen(5199, ok));
const profile = await mkdtemp(path.resolve('.tmp/cold-')), ctx = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true, viewport: { width: 1600, height: 900 }, args: ['--force-high-performance-gpu', '--ignore-gpu-blocklist'] });
const page = ctx.pages()[0], problems = [], outside = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text().slice(0, 300)); }); page.on('pageerror', (e) => problems.push(e.message));
page.on('request', (r) => { if (!r.url().startsWith('http://localhost:5199/') && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) outside.push(r.url()); });
const q = new URLSearchParams([...(flags.has('--q=preview') ? [['q', 'preview']] : []), ...(flags.has('--webgl') ? [['gl', 'webgl']] : [])]).toString(), ready = async () => { const t = Date.now(); await page.waitForFunction(() => document.querySelector('.ready') && !document.querySelector('.ready').hidden, null, { timeout: 180000 }); return ((Date.now() - t) / 1000).toFixed(1); };
let t = Date.now(); await page.goto(`http://localhost:5199/drift/?${q}`); await ready(); console.log('first visit ready after', ((Date.now() - t) / 1000).toFixed(1), 's');
await page.click('.go');
const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(), f = () => { n++; const t = performance.now() - t0; if (t > 6000) res((n / t) * 1000); else requestAnimationFrame(f); }; requestAnimationFrame(f); }));
console.log('walking at', fps.toFixed(1), 'frames a second,', await page.evaluate(() => `${innerWidth}x${innerHeight}`)); await page.screenshot({ path: '.tmp/dist.png' });
t = Date.now(); await page.reload(); await ready(); console.log('second visit ready after', ((Date.now() - t) / 1000).toFixed(1), 's');
console.log('requests to other hosts:', outside.length, '| console problems:', problems.length, problems.slice(0, 3));
await ctx.close(); server.close(); process.exit(0);
