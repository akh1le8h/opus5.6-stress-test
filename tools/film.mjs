// Renders the showcase film: one walk through the cove, no cuts, frame by frame.
//   node tools/film.mjs look  long|reel [wide|tall] --at=3,12,20     stills at these seconds, tiled, for judging
//   node tools/film.mjs rough long|reel [wide|tall] [--size=.5]      quick small version with sound, to judge the moves
//   node tools/film.mjs shoot long|reel [wide|tall]                  full quality, in pieces that survive an interruption
//   node tools/film.mjs sound long|reel [wide|tall]                  what the walk sounds like
//   node tools/film.mjs cut   long|reel [wide|tall] [--end=seconds]  puts picture and sound together in shots/
import http from 'node:http';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { openPage } from './browser.mjs';
const args = process.argv.slice(2), opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? '1']; }));
const [job = 'look', take = 'long', format = take === 'reel' ? 'tall' : 'wide'] = args.filter((a) => !a.startsWith('--')), dir = `.tmp/film/${take}-${format}`; mkdirSync(dir, { recursive: true });
const KRITA = 'C:/Program Files (x86)/Steam/steamapps/common/Krita/krita/bin/ffmpeg.exe';
const FF = process.env.FFMPEG ?? (spawnSync('ffmpeg', ['-version']).status === 0 ? 'ffmpeg' : KRITA);
const X264 = spawnSync(FF, ['-hide_banner', '-encoders']).stdout.toString().includes('libx264');
const h264 = (rate, crf) => (X264 ? ['-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf)] : ['-c:v', 'libopenh264', '-profile:v', 'high', '-coder', 'cabac', '-rc_mode', 'bitrate', '-b:v', rate, '-g', '48']);
const TAGS = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', '-movflags', '+faststart'], YUV = 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p';
const QUIET = ['-hide_banner', '-loglevel', 'error', '-y'];

/** Joins a picture (list of inputs) with the take's sound at an even loudness. */
function join(picture, out, rate, crf, curve = '') {
  const wav = `${dir}/sound.wav`, soft = 'acompressor=threshold=-22dB:ratio=2.5:attack=60:release=900:knee=6';
  const heard = spawnSync(FF, ['-hide_banner', '-i', wav, '-af', `${soft},ebur128`, '-f', 'null', '-'], { maxBuffer: 1e9 }).stderr.toString(), loud = Number(/I:\s+(-?[\d.]+) LUFS\s+Threshold/.exec(heard)?.[1]), len = Number(opt.end ?? statSync(wav).size / 8 / 48000);
  const p = spawnSync(FF, [...QUIET, ...picture, '-i', wav, '-map', '0:v', '-map', '1:a', '-vf', `${curve}${YUV}`, '-af', `${soft},volume=${(-18 - loud).toFixed(2)}dB,alimiter=limit=0.8:level=false:attack=3:release=80,afade=t=in:d=0.6,afade=t=out:st=${(len - 2).toFixed(2)}:d=2,aresample=48000`, '-r', '24', '-t', String(len), ...h264(rate, crf), '-c:a', 'aac', '-b:a', '256k', ...TAGS, out], { stdio: ['ignore', 'inherit', 'inherit'] });
  console.log(p.status === 0 ? `${out}: ${(statSync(out).size / 1e6).toFixed(0)} MB, sound was ${loud} LUFS` : 'JOIN FAILED'); return p.status ?? 1;
}
if (job === 'cut') { const n = JSON.parse(readFileSync(`${dir}/pieces.json`, 'utf8')); writeFileSync(`${dir}/list.txt`, n.map((f) => `file '${f}'`).join('\n')); process.exit(join(['-f', 'concat', '-safe', '0', '-i', `${dir}/list.txt`], opt.out ?? (take === 'reel' ? 'shots/reel.mp4' : 'shots/showcase.mp4'), opt.rate ?? '20M', 16)); }

// A build of its own, so edits and other visitors cannot disturb a long render.
const id = `${job}-${take}-${format}`, site = path.resolve(`.tmp/film/site-${id}`);
if (!opt.keep) execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', site, '--emptyOutDir', '--logLevel', 'error'], { stdio: 'inherit' });
let sink = async () => {};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }, server = http.createServer((q, s) => {
  if (q.method === 'POST') { const parts = []; q.on('data', (d) => parts.push(d)); q.on('end', async () => { await sink(Buffer.concat(parts)); s.end('ok'); }); return; }
  try { const f = path.join(site, q.url.split('?')[0].replace(/^\/$/, '/index.html')), b = readFileSync(f); s.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); s.end(b); } catch { s.writeHead(404); s.end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const small = job === 'look' || job === 'rough', size = opt.size ?? (small ? '0.5' : '1'), steps = opt.steps ?? (small ? 4 : 10);
let browser, page, errors, film;
async function start() {
  ({ browser, page, errors } = await openPage(`http://127.0.0.1:${server.address().port}/?film=${format}&take=${take}&q=full&steps=${steps}&size=${size}`, { width: 320, height: 180, profile: `film-${job}` }));
  await page.waitForFunction(() => window.__film || window.__driftError, null, { timeout: 180000 });
  film = await page.evaluate(() => window.__driftError ?? { frames: window.__film.frames, size: window.__film.size }); if (typeof film === 'string') throw new Error(film);
}
await start();
const [W, H] = film.size, raw = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`], t0 = Date.now(), spent = () => ((Date.now() - t0) / 1000).toFixed(0);
const pull = (n) => page.evaluate(async (n) => { for (let i = 0; i < n; i++) { const b = await window.__film.next(); await fetch('/frame', { method: 'POST', body: b }); } }, n);
const pipe = (a) => { const ff = spawn(FF, [...QUIET, ...a], { stdio: ['pipe', 'inherit', 'inherit'] }); sink = (b) => new Promise((ok) => ff.stdin.write(b, ok)); return () => { ff.stdin.end(); return new Promise((ok) => ff.on('close', ok)); }; };
async function hear() {
  const got = []; sink = async (b) => { got.push(b); };
  await page.evaluate(async () => { for (const ch of await window.__film.sound()) await fetch('/frame', { method: 'POST', body: ch }); });
  const n = got[0].length / 4, both = Buffer.alloc(n * 8); for (let i = 0; i < n; i++) for (const c of [0, 1]) got[c].copy(both, i * 8 + c * 4, i * 4, i * 4 + 4);
  spawnSync(FF, [...QUIET, '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', '-', '-c:a', 'pcm_f32le', `${dir}/sound.wav`], { input: both, stdio: ['pipe', 'inherit', 'inherit'] });
  console.log(`sound ${(n / 48000).toFixed(3)} s for ${(film.frames / 24).toFixed(3)} s of picture, took ${spent()} s`);
}
/** How the camera moved, in numbers. */
async function report() {
  const { path: p, bumps, events } = await page.evaluate(() => window.__film.log()); let go = 0, turn = 0, tg = 0, tt = 0;
  for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], dt = b[0] - a[0]; if (dt <= 0) continue; const v = Math.hypot(b[1] - a[1], b[3] - a[3]) / dt, w = (2 * Math.asin(Math.min(1, Math.hypot(b[4] - a[4], b[5] - a[5], b[6] - a[6]) / 2)) * 57.3) / dt; if (v > go) { go = v; tg = b[0]; } if (w > turn) { turn = w; tt = b[0]; } }
  console.log(`fastest walk ${go.toFixed(2)} m/s at ${tg.toFixed(1)} s, fastest turn ${turn.toFixed(0)} deg/s at ${tt.toFixed(1)} s`); console.log('events:', events.join(' | '));
  const seen = []; for (const b of bumps) { const l = seen[seen.length - 1]; if (l && b.t - l.to < 0.3) { l.to = b.t; l.by = Math.max(l.by, b.by); } else seen.push({ from: b.t, to: b.t, by: b.by }); } console.log('touches solid things:', seen.map((s) => `${s.from.toFixed(1)}-${s.to.toFixed(1)} s by ${(s.by * 100).toFixed(0)} cm`).join(', ') || 'never');
  writeFileSync(`${dir}/path.json`, JSON.stringify(p));
}
let failed = 0;
if (job === 'sound') { await page.evaluate(() => 0); await hear(); await report(); }
else {
  await page.evaluate(() => window.__film.open());
  if (job === 'look') {
    const at = (opt.at ?? '1,10,20,30').split(',').map((s) => Math.round(Number(s) * 24)).filter((f) => f < film.frames).sort((a, b) => a - b), cols = Number(opt.cols ?? Math.min(at.length, format === 'wide' ? 4 : 8)), w = Number(opt.w ?? (format === 'wide' ? 640 : 320)), WARM = 14;
    const done = pipe([...raw, '-r', '1', '-i', '-', '-vf', `scale=${w}:-2,tile=${cols}x${Math.ceil(at.length / cols)}`, '-frames:v', '1', '-update', '1', '-q:v', '2', opt.out ?? `${dir}/look.jpg`]), keep = sink; let f = 0;
    for (const t of at) { const run = Math.max(0, t - WARM - f); if (run) await page.evaluate((n) => window.__film.skip(n), run); f += run; sink = async () => {}; await pull(t - f); sink = keep; await pull(1); f = t + 1; }
    await done(); await report(); console.log(`took ${spent()} s`);
  } else if (job === 'rough') {
    const done = pipe([...raw, '-r', '24', '-i', '-', '-vf', YUV, ...h264('14M', 18), ...TAGS, `${dir}/rough-silent.mp4`]);
    for (let i = 0; i < film.frames; i += 48) { await pull(Math.min(48, film.frames - i)); if (i % 480 === 0) console.log(`${i}/${film.frames}, ${spent()} s`); }
    failed = await done(); await report(); console.log(`picture took ${spent()} s`);
  } else {
    // Pieces of ten seconds. If the graphics card drops out, the page is opened again and runs, step for step, to the missing piece.
    const PIECE = 240, n = Math.ceil(film.frames / PIECE), names = Array.from({ length: n }, (_, k) => `piece-${String(k).padStart(2, '0')}.mkv`), stamp = `${readdirSync(path.join(site, 'assets')).sort().join()} ${steps} ${size}`;
    if (!existsSync(`${dir}/stamp.txt`) || readFileSync(`${dir}/stamp.txt`, 'utf8') !== stamp) for (const f of names) rmSync(`${dir}/${f}`, { force: true });
    writeFileSync(`${dir}/stamp.txt`, stamp); writeFileSync(`${dir}/pieces.json`, JSON.stringify(names));
    let at = 0, falls = 0, opened = true;
    while (names.some((f) => !existsSync(`${dir}/${f}`)) && falls < 12) {
      const k = names.findIndex((f) => !existsSync(`${dir}/${f}`)), first = k * PIECE; let done = null;
      try {
        if (!opened) { await start(); await page.evaluate(() => window.__film.open()); at = 0; opened = true; }
        if (at < first) { const go = first - at; console.log(`running on ${go} frames to piece ${k + 1}`); await page.evaluate(([n, l]) => window.__film.resume(n, l), [go, Math.min(96, go)]); at = first; }
        const count = Math.min(PIECE, film.frames - first); done = pipe([...raw, '-r', '24', '-i', '-', '-c:v', 'ffv1', '-level', '3', '-slices', '12', '-pix_fmt', 'gbrp', `${dir}/part.mkv`]);
        for (let i = 0; i < count; i += 24) await pull(Math.min(24, count - i));
        if ((await done()) !== 0) throw new Error('could not write the piece');
        renameSync(`${dir}/part.mkv`, `${dir}/${names[k]}`); at = first + count; console.log(`${names[k]} (${k + 1} of ${n}), ${(Number(spent()) / 60).toFixed(1)} min`);
      } catch (e) { falls++; opened = false; console.log(`fell over (${falls}): ${String(e.message).slice(0, 120)}`); await done?.().catch(() => {}); await browser.close().catch(() => {}); await new Promise((ok) => setTimeout(ok, 15000)); }
    }
    failed = names.some((f) => !existsSync(`${dir}/${f}`)) ? 1 : 0; if (opened) await report();
  }
}
console.log('console problems:', errors.length, errors.slice(0, 3).join('\n')); await browser.close(); server.close();
if (job === 'rough' && opt.join) failed ||= join(['-i', `${dir}/rough-silent.mp4`], `${dir}/rough.mp4`, '14M', 18);
process.exit(failed);
