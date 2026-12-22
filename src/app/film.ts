// Film mode (?film): the world advances by a fixed step per picture, however long that picture takes to draw. Several
// steps are averaged while the shutter is open, which is what motion blur is. tools/film.mjs drives it.
import * as THREE from 'three/webgpu';
import { Fn, float, fract, max, mix, pow, saturate, select, sqrt, texture, uniform, uv, vec2, vec3, vec4, type N } from '../gfx/tsl';
import { luminance } from '../gfx/brdf';
import { hash22 } from '../gfx/noise';
import { makeRT, Pass } from '../gfx/pass';
import type { Pipeline } from '../gfx/pipeline';
import type { Cove } from '../world/cove';
import { takes } from './takes';
import { Walker } from './walker';

const FPS = 24;
type Format = 'wide' | 'tall';
export interface Film {
  name: string; frames: number; fps: number; size: [number, number];
  /** Lets light, sea and people settle at the start. */
  open(): Promise<void>;
  /** Runs the world on for some frames without drawing. */
  skip(frames: number): Promise<void>;
  /** Runs the world on in exactly the steps that filming takes, so a stopped render can be picked up; draws only the
   *  last `lit` frames, to let light and exposure settle. */
  resume(frames: number, lit: number): Promise<void>;
  /** Draws the next frame and returns its pixels, rows from the top, RGBA. */
  next(): Promise<Uint8Array>;
  /** Sound of the whole take, by taking the very same steps without drawing: left and right at 48 kHz. */
  sound(): Promise<Float32Array[]>;
  /** What the camera did, for judging moves: time, position, direction, field of view, focus; and where it met something solid. */
  log(): { path: number[][]; bumps: { t: number; by: number }[]; events: string[] };
}
declare global { interface Window { __film?: Film } }

const share = uniform(1) as N;

export function installFilm(cove: Cove, pipe: Pipeline, r: THREE.WebGPURenderer, format: Format, length: 'long' | 'reel', steps: number, size = 1): Film {
  const [W, H] = (format === 'wide' ? [1920, 1080] : [1080, 1920]).map((n) => Math.round((n * size) / 2) * 2), tall = format === 'tall';
  // Quick turns need more steps, or their blur falls apart into echoes.
  let n = steps, open = 1; const plan = (k: number) => { n = k; open = Math.max(1, Math.round(n * 0.75)); share.value = 1 / open; };
  // The shutter is open for half of each frame, and that half gets three quarters of the steps.
  const moment = (i: number) => (i <= open ? (0.5 * i) / open : 0.5 + (0.5 * (i - open)) / (n - open)) / FPS;
  pipe.setSize(W, H); pipe.post.outRes.value.set(W, H); pipe.post.grain.value = 0;
  const shown = makeRT(W, H, { type: THREE.UnsignedByteType, filter: 'nearest', name: 'film.shown' }), sum = makeRT(W, H, { filter: 'nearest', name: 'film.sum' }), print = makeRT(W, H, { type: THREE.UnsignedByteType, name: 'film.print' });

  // ---- shutter: add up light, not display values
  const add = new Pass('film.add', Fn(() => { const c = texture(shown.texture, uv()).level(0).xyz; return vec4(pow(c, vec3(2.2)).mul(share), 1); })(), (m) => { m.transparent = true; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; });
  const wipe = new Pass('film.wipe', vec4(0, 0, 0, 1));
  // ---- print: a gentle grade and fine grain that changes every frame
  const tick = uniform(0) as N;
  // ---- the time slider: the app's own scale, near sunset, drawn straight on the picture
  const BAND = tall ? 0.12 : 0.17, TOP = tall ? 0.68 : 0.77, paper = document.createElement('canvas'), ink = paper.getContext('2d')!; paper.width = W; paper.height = Math.round(H * BAND);
  const sheet = new THREE.CanvasTexture(paper); sheet.colorSpace = THREE.NoColorSpace; sheet.premultiplyAlpha = true; sheet.generateMipmaps = false; sheet.minFilter = THREE.LinearFilter; sheet.flipY = false;
  const shows = uniform(0) as N;
  const FROM = 17.75, TO = 20.5, height = (h: number) => { const v = Math.sin((42 * Math.PI) / 180) * Math.sin((17 * Math.PI) / 180) + Math.cos((42 * Math.PI) / 180) * Math.cos((17 * Math.PI) / 180) * Math.cos(((h - 12) * Math.PI) / 12); return v; };
  const slider = (hour: number, held: number) => {
    const w = paper.width, h = paper.height, u = (1.45 * (tall ? W : H)) / 1080, m = w * (tall ? 0.09 : 0.2), x = (q: number) => m + ((q - FROM) / (TO - FROM)) * (w - 2 * m), base = h * 0.6, y = (q: number) => base - height(q) * h * (height(q) > 0 ? 1.7 : 0.9);
    ink.clearRect(0, 0, w, h); ink.lineCap = 'round'; ink.shadowColor = 'rgba(10,14,20,0.8)'; ink.shadowBlur = 9 * u;
    ink.strokeStyle = 'rgba(247,240,226,0.95)'; ink.lineWidth = 2.4 * u; ink.beginPath(); ink.moveTo(m, base); ink.lineTo(w - m, base);
    for (let q = FROM; q <= TO + 1e-6; q += 0.25) { const big = Math.abs(q - Math.round(q)) < 1e-3; ink.moveTo(x(q), base); ink.lineTo(x(q), base + (big ? 17 : 9) * u); } ink.stroke();
    ink.strokeStyle = 'rgba(247,240,226,0.8)'; ink.lineWidth = 2 * u; ink.beginPath(); for (let i = 0; i <= 80; i++) { const q = FROM + ((TO - FROM) * i) / 80; if (i) ink.lineTo(x(q), y(q)); else ink.moveTo(x(q), y(q)); } ink.stroke();
    ink.strokeStyle = ink.fillStyle = '#b5432a'; ink.lineWidth = 3.4 * u; ink.beginPath(); ink.moveTo(x(hour), h * 0.12); ink.lineTo(x(hour), base + 17 * u); ink.stroke();
    ink.beginPath(); ink.arc(x(hour), y(hour), (12 + 3.5 * held) * u, 0, 7); ink.fill(); if (held > 0.01) { ink.globalAlpha = held; ink.lineWidth = 2.6 * u; ink.beginPath(); ink.arc(x(hour), y(hour), 22 * u, 0, 7); ink.stroke(); ink.globalAlpha = 1; }
    sheet.needsUpdate = true;
  };
  const develop = new Pass('film.print', Fn(() => {
    const q = uv().toVar(), c = pow(max(texture(sum.texture, q).level(0).xyz, 0), vec3(1 / 2.2)).toVar(), l = luminance(c).toVar();
    // Soft shoulder and toe, a breath of teal below and of amber above.
    c.assign(mix(c, c.mul(c).mul(float(3).sub(c.mul(2))), 0.34));
    c.addAssign(vec3(-0.006, 0.001, 0.008).mul(float(1).sub(l)).mul(l.mul(4).min(1))); c.addAssign(vec3(0.008, 0.002, -0.008).mul(l));
    c.assign(mix(vec3(luminance(c)), c, 1.1));
    const cell = (s: number): N => { const g = q.mul(vec2(W, H)).div(s).floor(), h = hash22(g.add(vec2(fract(tick.mul(0.618)).mul(1711), fract(tick.mul(0.381)).mul(977)))); return h.x.add(h.y).sub(1); };
    const grain = cell(1).mul(0.6).add(cell(2).mul(0.55));
    c.addAssign(grain.mul(0.022).mul(sqrt(max(l, 0)).mul(float(1.1).sub(l)).add(0.04)));
    const s = vec2(q.x, q.y.sub(TOP).div(BAND)).toVar(), o = texture(sheet, s).level(0).mul(shows).mul(select(s.y.greaterThan(0).and(s.y.lessThan(1)), float(1), float(0))).toVar();
    c.assign(c.mul(o.w.oneMinus()).add(o.xyz));
    return vec4(saturate(select(c.lessThan(vec3(0)), vec3(0), c)), 1);
  })());

  // ---- the walk
  let frame = 0, time = 40, now = 0, blind = false;
  const cam = pipe.camera, path: number[][] = [], events: string[] = [];
  const walker: Walker = new Walker(cove, takes(cove, () => walker, () => now)[length], tall), take = walker.take, FRAMES = Math.round(take.secs * FPS);
  cam.near = 0.06;
  const queue = () => (r as unknown as { backend: { device?: GPUDevice } }).backend.device?.queue.onSubmittedWorkDone();
  const step = (sec: number, dt: number) => {
    now = sec; time += dt; cove.hour = walker.hourAt(sec);
    const { focus, stop, ev } = walker.step(sec, dt, cam);
    cove.player.copy(walker.head); cove.flow = 0; pipe.post.focus.value = focus; pipe.post.fstop.value = stop; pipe.post.ev.value = ev;
    pipe.begin(dt, time); cove.update(dt); r.info.reset(); if (!blind) pipe.render(dt, shown);
  };
  const [S0, S1] = take.slider, ramp = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
  const overlay = (t: number) => { const on = ramp((t - S0 + 0.35) / 0.5) * ramp((S1 + 1.1 - t) / 0.8); shows.value = on; if (on > 0) slider(walker.hourAt(t), ramp((t - S0 + 0.1) / 0.3) * ramp((S1 - t + 0.25) / 0.3)); };
  const note = (t: number) => {
    path.push([t, ...cam.position.toArray(), ...cam.getWorldDirection(new THREE.Vector3()).toArray(), cam.fov, pipe.post.focus.value as number].map((v) => Math.round(v * 1e4) / 1e4));
    const now = `him ${cove.couple.doing('him')} her ${cove.couple.doing('her')} lamp ${cove.home.lamp.power > 0.05 ? 'lit' : 'dark'} gull ${cove.life.gulls.standing(1) ? 'stands' : 'flies'}`; if (!events.length || !events[events.length - 1].endsWith(now)) events.push(`${t.toFixed(1)}  ${now}`);
  };
  plan(steps);
  const settle = 72, before = (settle + 3) / FPS;
  const warm = (i: number) => { if (i < settle) step(0, 1 / FPS); else for (let j = 0; j < steps; j++) step(0, 1 / FPS / steps); };
  const busy = () => plan(Math.round(steps * Math.min(2.4, Math.max(1, walker.swing / 0.4))));
  const expose = (f: number, each?: (i: number) => void) => { const last = 1 / FPS - moment(n - 1); busy(); for (let i = 0; i < n; i++) { step(f / FPS + moment(i), i ? moment(i) - moment(i - 1) : last); each?.(i); } note(f / FPS); };
  /** The same, handing the graphics card a little at a time: it may be busy with other programs, and Windows resets it if one job takes too long. */
  const gently = async (f: number, each?: (i: number) => void) => { const last = 1 / FPS - moment(n - 1); busy(); for (let i = 0; i < n; i++) { step(f / FPS + moment(i), i ? moment(i) - moment(i - 1) : last); each?.(i); if (i % 2) await queue(); } note(f / FPS); };

  const film: Film = {
    name: `${take.name}-${format}`, frames: FRAMES, fps: FPS, size: [W, H],
    async open() { pipe.post.reset(); for (let i = 0; i < settle + 3; i++) { warm(i); if (i % 4 === 3) await queue(); } },
    async skip(n) { blind = true; for (let i = 0; i < n; i++, frame++) { step(frame / FPS, 1 / FPS); note(frame / FPS); if (i % 3 === 2) await queue(); } blind = false; pipe.post.reset(); },
    async resume(n, lit) { for (let i = 0; i < n; i++, frame++) { blind = i < n - lit; if (i === n - lit) pipe.post.reset(); if (blind) { expose(frame); if (i % 2) await queue(); } else await gently(frame); } blind = false; },
    async sound() {
      blind = true;
      const RATE = 48000, c = new OfflineAudioContext(2, Math.round((before + FRAMES / FPS) * RATE), RATE);
      await cove.sound.record(c);
      let broke: unknown = null;
      const at = (i: number) => { void c.suspend(i / FPS).then(async () => { try { if (i < settle + 3) warm(i); else expose(i - settle - 3); if (i % 4 === 3) await queue(); if (i + 1 < settle + 3 + FRAMES) at(i + 1); } catch (e) { broke = e; } await c.resume(); }); };
      at(0);
      const b = await c.startRendering(); if (broke) throw broke;
      return [0, 1].map((ch) => b.getChannelData(ch).slice(Math.round(before * RATE)));
    },
    async next() {
      wipe.render(r, sum);
      await gently(frame, (i) => { if (i < open) add.render(r, sum); });
      overlay(frame / FPS); tick.value = frame + 1; develop.render(r, print); frame++;
      const px = await r.readRenderTargetPixelsAsync(print, 0, 0, W, H);
      return new Uint8Array(px.buffer, px.byteOffset, px.byteLength);
    },
    log: () => ({ path, bumps: walker.bumped, events }),
  };
  return (window.__film = film);
}
