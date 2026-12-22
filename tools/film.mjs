// Renders the showcase film offline, frame by frame.
//   node tools/film.mjs look [wide|tall] [shots 1-8, e.g. 1,4] [--at=0,.5,1]   contact sheet of stills, for judging
//   node tools/film.mjs shoot [wide|tall] [shots] [--steps=8]                  lossless master per shot in .tmp/film
//   node tools/film.mjs sound [wide|tall] [shots]                            what the cove sounds like along each move
//   node tools/film.mjs cut  [wide|tall]                                       cross-fades and encodes to shots/
import http from 'node:http';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { openPage } from './browser.mjs';
const [job = 'look', format = 'wide', which = '1,2,3,4,5,6,7,8', ...rest] = process.argv.slice(2), opt = Object.fromEntries([which, ...rest].filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const list = (which.startsWith('--') ? '1,2,3,4,5,6,7,8' : which).split(',').map((n) => n - 1), [W, H] = format === 'wide' ? [1920, 1080] : [1080, 1920], dir = `.tmp/film/${format}`;
mkdirSync(dir, { recursive: true });
const KRITA = 'C:/Program Files (x86)/Steam/steamapps/common/Krita/krita/bin/ffmpeg.exe';
const FF = process.env.FFMPEG ?? (spawnSync('ffmpeg', ['-version']).status === 0 ? 'ffmpeg' : KRITA);
const FADE = format === 'wide' ? 1.0 : 0.75;

if (job === 'cut') {
  const meta = JSON.parse(readFileSync(`${dir}/shots.json`, 'utf8')), n = meta.length, out = opt.out ?? (format === 'wide' ? 'shots/showcase.mp4' : 'shots/reel.mp4');
  const args = [...meta.flatMap((s) => ['-i', `${dir}/${s.name}.mkv`]), ...meta.flatMap((s) => ['-i', `${dir}/${s.name}.wav`])];
  // Picture: dissolves, and a last touch on the whites. Sound: the same dissolves at equal power, so the sea never dips.
  let v = '', s = '', lv = '0:v', ls = `${n}:a`, at = meta[0].frames / 24;
  for (let i = 1; i < n; i++) {
    at -= FADE; v += `[${lv}][${i}:v]xfade=transition=fade:duration=${FADE}:offset=${at.toFixed(4)}[v${i}];`; lv = `v${i}`; at += meta[i].frames / 24;
    s += `[${ls}][${n + i}:a]acrossfade=d=${FADE}:c1=qsin:c2=qsin[s${i}];`; ls = `s${i}`;
  }
  s += `[${ls}]afade=t=in:d=0.5,afade=t=out:st=${(at - 1.5).toFixed(3)}:d=1.5`;
  // A wave breaking at the lens is ten decibels above the rest; ease it down a little.
  s += ',acompressor=threshold=-22dB:ratio=2.5:attack=60:release=900:knee=6';
  const ff = (a, o) => spawnSync(FF, ['-hide_banner', '-y', ...a], { maxBuffer: 1e9, ...o }), found = ff([...args, '-filter_complex', `${s},ebur128[m]`, '-map', '[m]', '-f', 'null', '-']).stderr.toString();
  const loud = Number(/I:\s+(-?[\d.]+) LUFS\s+Threshold/.exec(found)?.[1]); if (!Number.isFinite(loud)) { console.log(found.slice(-600)); process.exit(1); }
  const g = `${v}[${lv}]curves=all='${opt.curve ?? '0/0 0.25/0.235 0.5/0.515 0.75/0.8 1/1'}',scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v];${s},volume=${(-18 - loud).toFixed(2)}dB,alimiter=limit=0.8:level=false:attack=3:release=80,aresample=48000[a]`;
  const x264 = spawnSync(FF, ['-hide_banner', '-encoders']).stdout.toString().includes('libx264');
  const enc = x264 ? ['-c:v', 'libx264', '-preset', 'slow', '-crf', '16'] : ['-c:v', 'libopenh264', '-profile:v', 'high', '-coder', 'cabac', '-rc_mode', 'bitrate', '-b:v', opt.rate ?? '20M', '-maxrate', '40M', '-g', '48'];
  const p = ff(['-loglevel', 'warning', ...args, '-filter_complex', g, '-map', '[v]', '-map', '[a]', '-r', '24', ...enc, '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', out], { stdio: ['ignore', 'inherit', 'inherit'] });
  console.log(p.status === 0 ? `${out}: ${at.toFixed(2)} s, ${(statSync(out).size / 1e6).toFixed(0)} MB, sound was ${loud} LUFS` : 'CUT FAILED'); process.exit(p.status ?? 1);
}

// A build of its own, so edits and other visitors cannot disturb a long render.
const site = path.resolve(job === 'shoot' ? '.tmp/film/site' : `.tmp/film/site-${job}`), port = { shoot: 5197, sound: 5198, look: 5199 }[job];
if (!opt.keep) execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', site, '--emptyOutDir', '--logLevel', 'error'], { stdio: 'inherit' });
let sink = null;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }, server = http.createServer((q, s) => {
  if (q.method === 'POST') { const parts = []; q.on('data', (d) => parts.push(d)); q.on('end', async () => { await sink(Buffer.concat(parts)); s.end('ok'); }); return; }
  try { const f = path.join(site, q.url.split('?')[0].replace(/^\/$/, '/index.html')); const b = readFileSync(f); s.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); s.end(b); } catch { s.writeHead(404); s.end(); }
});
await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
const { browser, page, errors } = await openPage(`http://127.0.0.1:${port}/?film=${format}&q=full&steps=${opt.steps ?? (job === 'look' ? 4 : 8)}`, { width: 320, height: 180, profile: `film-${opt.profile ?? { shoot: 'a', sound: 's', look: 'b' }[job]}` });
await page.waitForFunction(() => window.__film || window.__driftError, null, { timeout: 180000 });
const shots = await page.evaluate(() => window.__driftError ?? window.__film.shots); if (!Array.isArray(shots)) { console.log(shots); process.exit(1); }
if (job === 'shoot') writeFileSync(`${dir}/shots.json`, JSON.stringify(shots));
const pull = (n) => page.evaluate(async (n) => { for (let i = 0; i < n; i++) { const b = await window.__film.next(); await fetch('/frame', { method: 'POST', body: b }); } }, n);
let failed = 0;
// Smoothness of the moves themselves: turning and travel per frame, and how much they change from one frame to the next.
for (const k of list) {
  const p = await page.evaluate((k) => window.__film.path(k), k), turn = [], go = [];
  for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i]; go.push(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])); turn.push(2 * Math.asin(Math.min(1, Math.hypot(b[3] - a[3], b[4] - a[4], b[5] - a[5]) / 2)) * 57.3); }
  const jolt = (l) => Math.max(...l.slice(1).map((v, i) => Math.abs(v - l[i])));
  console.log(shots[k].name.padEnd(20), `${(p.length / 24).toFixed(1)} s, fastest ${(Math.max(...go) * 24).toFixed(2)} m/s and ${(Math.max(...turn) * 24).toFixed(1)} deg/s, largest change per frame ${(jolt(go) * 24).toFixed(3)} m/s, ${(jolt(turn) * 24).toFixed(2)} deg/s`);
}
if (job === 'look') {
  const at = (opt.at ?? '0,.25,.5,.75,1').split(',').map(Number), cols = at.length, w = format === 'wide' ? 640 : 360, h = Math.round((w * H) / W);
  const ff = spawn(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', '1', '-i', '-', '-vf', `scale=${opt.full ? W : w}:${opt.full ? H : h},tile=${cols}x${list.length}`, '-frames:v', '1', '-update', '1', '-q:v', '2', opt.out ?? `${dir}/look.jpg`], { stdio: ['pipe', 'inherit', 'inherit'] });
  sink = (b) => new Promise((ok) => ff.stdin.write(b, ok));
  for (const k of list) for (const t of at) { await page.evaluate(([k, f, s]) => window.__film.open(k, f, s), [k, Math.round(t * (shots[k].frames - 1)), Number(opt.settle ?? 40)]); await pull(1); }
  ff.stdin.end(); await new Promise((ok) => ff.on('close', ok));
} else if (job === 'sound') for (const k of list) {
  const t0 = Date.now(), got = []; sink = async (b) => { got.push(b); };
  await page.evaluate(async (k) => { for (const ch of await window.__film.sound(k)) await fetch('/frame', { method: 'POST', body: ch }); }, k);
  const n = got[0].length / 4, both = Buffer.alloc(n * 8); for (let i = 0; i < n; i++) for (const c of [0, 1]) got[c].copy(both, i * 8 + c * 4, i * 4, i * 4 + 4);
  const p = spawnSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', '-', '-c:a', 'pcm_f32le', `${dir}/${shots[k].name}.wav`], { input: both, stdio: ['pipe', 'inherit', 'inherit'] });
  if (p.status !== 0) failed++;
  console.log(`${shots[k].name} sound ${(n / 48000).toFixed(3)} s for ${(shots[k].frames / 24).toFixed(3)} s of picture, took ${((Date.now() - t0) / 1000).toFixed(0)} s`);
} else for (const k of list) {
  const s = shots[k], out = `${dir}/${s.name}`, t0 = Date.now(), ff = spawn(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', '24', '-i', '-', '-c:v', 'ffv1', '-level', '3', '-slices', '12', '-pix_fmt', 'gbrp', `${out}.part.mkv`], { stdio: ['pipe', 'inherit', 'inherit'] });
  sink = (b) => new Promise((ok) => ff.stdin.write(b, ok));
  await page.evaluate((k) => window.__film.open(k), k);
  for (let i = 0; i < s.frames; i += 24) { await pull(Math.min(24, s.frames - i)); if (i % 72 === 0) console.log(`${s.name} ${i}/${s.frames}  ${((Date.now() - t0) / 1000 / (i + 24)).toFixed(2)} s a frame`); }
  ff.stdin.end(); const code = await new Promise((ok) => ff.on('close', ok));
  if (code === 0) renameSync(`${out}.part.mkv`, `${out}.mkv`); else failed++;
  console.log(`${s.name} ${code === 0 ? 'done' : 'FAILED'} in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
}
console.log('console problems:', errors.length, errors.slice(0, 3).join('\n')); await browser.close(); server.close(); process.exit(failed);
