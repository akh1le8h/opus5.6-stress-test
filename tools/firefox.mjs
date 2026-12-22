// Runs Drift in the installed Firefox, invisible and with its own empty profile, over WebDriver BiDi:
//   node tools/firefox.mjs [query] [seconds to let it draw]     e.g.  node tools/firefox.mjs "q=preview" 6
// Put `plain` in the query to leave WebGPU switched off, as in a Firefox that has none.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { ensureServer, BASE } from './browser.mjs';
const [query = '', secs = '5'] = process.argv.slice(2), PORT = 9444, exe = process.env.FIREFOX ?? 'C:/Program Files/Mozilla Firefox/firefox.exe';
const stop = await ensureServer(), profile = mkdtempSync(path.resolve('.tmp/firefox-'));
// An invisible Firefox has no graphics process, and by default WebGPU only runs in one.
if (!query.includes('plain')) writeFileSync(path.join(profile, 'user.js'), 'user_pref("dom.webgpu.enabled", true);\nuser_pref("dom.webgpu.allow-in-parent", true);\nuser_pref("gfx.webgpu.ignore-blocklist", true);\n');
const p = spawn(exe, ['-headless', '-no-remote', '-profile', profile, '--remote-debugging-port', String(PORT), 'about:blank'], { stdio: 'ignore' });
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
let ws; for (let i = 0; i < 40 && !ws; i++) { await nap(400); ws = await new Promise((ok) => { const s = new WebSocket(`ws://127.0.0.1:${PORT}/session`); s.onopen = () => ok(s); s.onerror = () => ok(null); }); }
let id = 0; const open = new Map(), logs = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { const q = open.get(d.id); open.delete(d.id); d.type === 'error' ? q[1](new Error(`${d.error}: ${d.message}`)) : q[0](d.result); } else if (d.method === 'log.entryAdded' && ['error', 'warn'].includes(d.params.level)) logs.push(`[${d.params.level}] ${String(d.params.text).slice(0, 500)}`); };
const send = (method, params = {}) => new Promise((ok, no) => { open.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); });
try {
  await send('session.new', { capabilities: {} }); await send('session.subscribe', { events: ['log.entryAdded'] });
  const context = (await send('browsingContext.getTree')).contexts[0].context, run = async (e) => { const r = await send('script.evaluate', { expression: `(async () => JSON.stringify(await (${e})))()`, target: { context }, awaitPromise: true }); if (r.type === 'exception') throw new Error(r.exceptionDetails.text); return JSON.parse(r.result.value); };
  await send('browsingContext.setViewport', { context, viewport: { width: 1280, height: 720 } });
  await send('browsingContext.navigate', { context, url: `${BASE}?bench=1&${query}`, wait: 'interactive' });
  console.log('gpu', JSON.stringify(await run(`(async () => { const o = {}; for (const pp of ['none', 'high-performance', 'low-power']) { const a = await navigator.gpu?.requestAdapter(pp === 'none' ? {} : { powerPreference: pp }); o[pp] = a ? [a.info?.vendor, a.info?.architecture, a.info?.device, a.info?.description].filter(Boolean).join(' ') || 'unnamed' : null; if (a && pp === 'none') { o.core = a.features.has('core-features-and-limits'); o.f32filter = a.features.has('float32-filterable'); o.textures = a.limits.maxSampledTexturesPerShaderStage; } } return o; })()`)));
  if (query.includes('only-gpu')) throw new Error('stopping after the adapter check, as asked');
  const t = Date.now(); let state = null; while (Date.now() - t < 100000) { state = await run('window.__driftError ?? (window.__drift?.ready ? [window.__drift.backend, window.__drift.adapter] : null)'); if (state) break; await nap(700); }
  console.log('ready after', ((Date.now() - t) / 1000).toFixed(1), 's', JSON.stringify(state)?.slice(0, 500));
  if (Array.isArray(state)) { // The first frames compile shaders; only what comes after says how fast it runs.
    const r = await run(`(async () => { window.__drift.go('cove-wide'); const T = [], t0 = performance.now(); let last = t0; while (last - t0 < 55000) { await window.__drift.frames(1); const now = performance.now(); T.push(now - last); last = now; if (T.length > 12 && T.slice(-12).every((v) => v < 1.6 * Math.min(...T.slice(-12))) && last - t0 > ${Number(secs) * 1000}) break; } return { warm: T.slice(0, 8).map(Math.round), last: T.slice(-12), n: T.length, total: last - t0 }; })()`);
    console.log('first frames, ms:', r.warm.join(' '), '|', r.n, 'frames in', (r.total / 1000).toFixed(1), 's | settled at', (12000 / r.last.reduce((a, b) => a + b, 0)).toFixed(1), 'frames a second, 1280x720'); }
  const smi = spawnSync('nvidia-smi', ['--query-gpu=utilization.gpu,memory.used', '--format=csv,noheader']); console.log('nvidia:', smi.stdout?.toString().trim());
  writeFileSync('.tmp/firefox.png', Buffer.from((await send('browsingContext.captureScreenshot', { context })).data, 'base64'));
} catch (e) { console.log('FIREFOX TEST FAILED', e.message.slice(0, 600)); }
console.log('console problems:', logs.length, logs.slice(0, 4).join('\n'));
try { await Promise.race([send('browser.close'), nap(3000)]); } catch { /* already gone */ }
p.kill(); await nap(800); try { rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 400 }); } catch { /* still locked: left in .tmp */ } stop(); process.exit(0);
