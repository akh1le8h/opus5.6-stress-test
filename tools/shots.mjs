// node tools/shots.mjs [spot,spot|all] [--cam=x,y,z,tx,ty,tz,hour,fov;...] [--out=dir] [--q=preview] [--webgl] [--size=WxH] [--frames=N] [--hour=H]
import { mkdirSync } from 'node:fs';
import { ensureServer, openPage, BASE } from './browser.mjs';
const args = process.argv.slice(2);
const names = args.find((a) => !a.startsWith('--')) ?? 'all';
const flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v = '1'] = a.slice(2).split('='); return [k, v]; }));
const out = flags.out ?? '.tmp/shots';
mkdirSync(out, { recursive: true });
const [w, h] = (flags.size ?? '1280x720').split('x').map(Number);
const stop = await ensureServer();
const q = new URLSearchParams({ bench: '1', ...(flags.q ? { q: flags.q } : {}), ...(flags.webgl ? { gl: 'webgl' } : {}) });
for (const kv of (flags.p ?? '').split(',').filter(Boolean)) { const [k, v = '1'] = kv.split(':'); q.set(k, v); }
const { browser, page, errors } = await openPage(`${BASE}?${q}`, { width: w, height: h, dpr: Number(flags.dpr ?? 1), profile: flags.profile ?? 'main' });
let code = 0;
try {
  const t0 = Date.now();
  await page.waitForFunction(() => window.__drift?.ready || window.__driftError, null, { timeout: Number(flags.timeout ?? 180000) });
  const info = await page.evaluate(() => window.__driftError ?? { b: window.__drift.backend, a: window.__drift.adapter, spots: window.__drift.spots });
  console.log(`ready in ${((Date.now() - t0) / 1000).toFixed(1)} s`, JSON.stringify(info.b ? [info.b, info.a] : info));
  const list = names === 'all' ? info.spots : names === 'main' ? info.spots.slice(0, 8) : names.split(',');
  if (flags.cam || flags.follow) list.length = 0;
  for (const [i, c] of (flags.cam ?? '').split(';').filter(Boolean).entries()) list.push(`cam${i}:${c}`);
  for (const [i, c] of (flags.follow ?? '').split(';').filter(Boolean).entries()) list.push(`follow${i}:${c}`);
  for (const s of list) {
    if (s === 'phone' && names !== 'phone') await page.setViewportSize({ width: 412, height: 892 });
    const r = await page.evaluate(async ([s, n, hour]) => {
      if (s.startsWith('follow')) { const [k, i, ...v] = s.split(':')[1].split(','); window.__drift.follow(k, Number(i), v.map(Number)); }
      else if (s.startsWith('cam')) window.__drift.look(s.split(':')[1].split(',').map(Number));
      else window.__drift.go(s, hour ? Number(hour) : undefined);
      await window.__drift.frames(4);
      const t = performance.now();
      await window.__drift.frames(n);
      return { ms: (performance.now() - t) / n, ...window.__drift.stats() };
    }, [s, Number(flags.frames ?? 40), flags.hour ?? '']);
    if (errors.some((e) => e.startsWith('[error]') || e.startsWith('[pageerror]')) && !flags.force) throw new Error('stopped: errors in the console');
    if (flags.seq) {
      // Several moments of the same view on one sheet: --seq=count,framesBetween
      const [n, gap] = flags.seq.split(',').map(Number), pics = [];
      for (let i = 0; i < n; i++) { pics.push((await page.screenshot({ type: 'jpeg', quality: 85 })).toString('base64')); await page.evaluate((g) => window.__drift.frames(g), gap); }
      const sheet = await browser.newPage(), cols = Math.ceil(Math.sqrt(n));
      await sheet.setViewportSize({ width: cols * w, height: Math.ceil(n / cols) * h });
      await sheet.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},${w}px)">${pics.map((p) => `<img src="data:image/jpeg;base64,${p}">`).join('')}</body>`);
      await sheet.screenshot({ path: `${out}/${s.split(':')[0]}-seq.jpg`, type: 'jpeg', quality: 80 });
      await sheet.close(); await page.bringToFront();
      console.log(`${s} sheet of ${n}`);
      continue;
    }
    await page.screenshot({ path: `${out}/${s.split(':')[0]}.${flags.jpg ? 'jpg' : 'png'}`, ...(flags.jpg ? { type: 'jpeg', quality: Number(flags.jpg) > 1 ? Number(flags.jpg) : 88 } : {}) });
    console.log(`${s.padEnd(16)} ${(1000 / r.ms).toFixed(1)} fps  ${r.ms.toFixed(1)} ms  ${r.calls} calls  ${(r.triangles / 1e6).toFixed(2)} Mtri  gpu ${Object.entries(r.gpu).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' ')}`);
    if (s === 'phone' && names !== 'phone') await page.setViewportSize({ width: w, height: h });
  }
} catch (e) { console.log('SHOTS FAILED', e.message); code = 1; }
console.log(`console problems: ${errors.length}`);
await browser.close();
stop();
process.exit(code);
