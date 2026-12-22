// Film mode (?film): the world advances by a fixed step per picture, however long that picture takes to draw. Several
// steps are averaged while the shutter is open, which is what motion blur is. tools/film.mjs drives it.
import * as THREE from 'three/webgpu';
import { Fn, float, fract, max, mix, pow, saturate, select, sqrt, texture, uniform, uv, vec2, vec3, vec4, type N } from '../gfx/tsl';
import { luminance } from '../gfx/brdf';
import { hash22 } from '../gfx/noise';
import { makeRT, Pass } from '../gfx/pass';
import type { Pipeline } from '../gfx/pipeline';
import type { Cove } from '../world/cove';
import { SHOTS, type Move, type Point, type Shot } from './shots';

const FPS = 24;
type Format = 'wide' | 'tall';
export interface Film {
  shots: { name: string; frames: number }[];
  /** Goes to a point in a shot (frame number) and lets light, focus and simulation settle there. */
  open(shot: number, frame?: number, settle?: number): Promise<void>;
  /** Camera of every frame of a shot, without drawing: position, direction, field of view. */
  path(shot: number): number[][];
  /** Sound of a whole shot, by taking the very same steps without drawing: left and right at 48 kHz. Shots must be
   *  taken in the order they were filmed, or gulls and people will be somewhere else. */
  sound(shot: number): Promise<Float32Array[]>;
  /** Draws the next frame and returns its pixels, rows from the top, RGBA. */
  next(): Promise<Uint8Array>;
}
declare global { interface Window { __film?: Film } }

export function installFilm(cove: Cove, pipe: Pipeline, r: THREE.WebGPURenderer, format: Format, base: number): Film {
  const [W, H] = format === 'wide' ? [1920, 1080] : [1080, 1920];
  let steps = base, open = 1;
  // The shutter is open for half of each frame, and that half gets three quarters of the steps.
  const moment = (i: number) => (i <= open ? (0.5 * i) / open : 0.5 + (0.5 * (i - open)) / (steps - open)) / FPS;
  pipe.setSize(W, H); pipe.post.outRes.value.set(W, H); pipe.post.grain.value = 0;
  const shown = makeRT(W, H, { type: THREE.UnsignedByteType, filter: 'nearest', name: 'film.shown' }), sum = makeRT(W, H, { filter: 'nearest', name: 'film.sum' }), print = makeRT(W, H, { type: THREE.UnsignedByteType, name: 'film.print' });

  // ---- shutter: add up light, not display values
  const share = uniform(1) as N;
  const add = new Pass('film.add', Fn(() => { const c = texture(shown.texture, uv()).level(0).xyz; return vec4(pow(c, vec3(2.2)).mul(share), 1); })(), (m) => { m.transparent = true; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; });
  const wipe = new Pass('film.wipe', vec4(0, 0, 0, 1));
  // ---- print: a gentle grade and fine grain that changes every frame
  const tick = uniform(0) as N;
  const develop = new Pass('film.print', Fn(() => {
    const q = uv().toVar(), c = pow(max(texture(sum.texture, q).level(0).xyz, 0), vec3(1 / 2.2)).toVar(), l = luminance(c).toVar();
    // Soft shoulder and toe, a breath of teal below and of amber above.
    c.assign(mix(c, c.mul(c).mul(float(3).sub(c.mul(2))), 0.16));
    c.addAssign(vec3(-0.006, 0.001, 0.008).mul(float(1).sub(l)).mul(l.mul(4).min(1))); c.addAssign(vec3(0.008, 0.002, -0.008).mul(l));
    c.assign(mix(vec3(luminance(c)), c, 1.05));
    const cell = (s: number): N => { const g = q.mul(vec2(W, H)).div(s).floor(), h = hash22(g.add(vec2(fract(tick.mul(0.618)).mul(1711), fract(tick.mul(0.381)).mul(977)))); return h.x.add(h.y).sub(1); };
    const grain = cell(1).mul(0.6).add(cell(2).mul(0.55));
    c.addAssign(grain.mul(0.022).mul(sqrt(max(l, 0)).mul(float(1.1).sub(l)).add(0.04)));
    return vec4(saturate(select(c.lessThan(vec3(0)), vec3(0), c)), 1);
  })());

  // ---- camera moves
  let shot: Shot = SHOTS[0], move: Move = shot[format], eye!: (u: number) => THREE.Vector3, at!: typeof eye, sharp!: typeof eye, frame = 0, time = 40;
  const cam = pipe.camera, near = cam.near, count = (s: Shot) => Math.round((s[format].secs + (s[format].hold ?? 0)) * FPS);
  const place = ([x, h, z, abs]: Point) => new THREE.Vector3(x, abs ? h : Math.max(cove.floor.at(x, z), 0) + h, z);
  const pathOf = (p: Point[]) => { const c = new THREE.CatmullRomCurve3(p.map(place), false, 'centripetal'); c.arcLengthDivisions = 600; return c; };
  /** Aim and focus reach their nth point as the camera reaches its own; a natural cubic spline, so pans never kink. */
  const along = (p: Point[], lead: Point[]) => {
    const c = pathOf(lead), L = c.getLengths(600), n = p.length - 1, u = p.map((_, i) => L[Math.round((i / n) * 600)] / L[600]), v = p.map(place), h = u.slice(1).map((x, i) => x - u[i]);
    const m = (['x', 'y', 'z'] as const).map((k) => {
      const a = new Array<number>(n + 1).fill(0), b = new Array<number>(n + 1).fill(0);
      for (let i = 1; i < n; i++) { const d = 2 * (h[i - 1] + h[i]) - h[i - 1] * a[i - 1]; a[i] = h[i] / d; b[i] = (6 * ((v[i + 1][k] - v[i][k]) / h[i] - (v[i][k] - v[i - 1][k]) / h[i - 1]) - h[i - 1] * b[i - 1]) / d; }
      const s = new Array<number>(n + 1).fill(0); for (let i = n - 1; i > 0; i--) s[i] = b[i] - a[i] * s[i + 1];
      return s;
    });
    return (q: number) => {
      let i = 0; while (i < n - 1 && q > u[i + 1]) i++;
      const A = (u[i + 1] - q) / h[i], B = 1 - A, w = (h[i] * h[i]) / 6, f = (k: 'x' | 'y' | 'z', s: number[]) => A * v[i][k] + B * v[i + 1][k] + ((A ** 3 - A) * s[i] + (B ** 3 - B) * s[i + 1]) * w;
      return new THREE.Vector3(f('x', m[0]), f('y', m[1]), f('z', m[2]));
    };
  };
  /** Distance travelled by time: speeds up over `a` of the move, slows down over `b`, with no jerk at either end. */
  const ease = (t: number, [a, b]: [number, number]) => { const S = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k ** 6 - 3 * k ** 5 + 2.5 * k ** 4; }; const up = (x: number) => (x < a ? a * S(x / a) : a * 0.5 + (x - a)), total = up(1 - b) + b * 0.5; return (t < 1 - b ? up(t) : total - b * S((1 - t) / b)) / total; };
  const aim = (sec: number) => {
    const t = Math.min(1, Math.max(0, sec / move.secs)), u = ease(t, shot.ease ?? [0.3, 0.3]), e = eye(u);
    cam.position.copy(e); cam.up.set(0, 1, 0); cam.near = shot.near ?? near; cam.fov = move.fov[0] + (move.fov[1] - move.fov[0]) * u; cam.lookAt(at(u));
    const f = sharp(u).sub(e), d = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    pipe.post.focus.value = Math.max(0.4, f.dot(d)); cove.hour = shot.hour[0] + (shot.hour[1] - shot.hour[0]) * t;
  };
  const set = (k: number) => {
    shot = SHOTS[k]; move = shot[format]; steps = Math.round(base * (shot.finer ?? 1)); open = Math.max(1, Math.round(steps * 0.75)); share.value = 1 / open; const way = pathOf(move.eye); eye = (u) => way.getPointAt(u); at = along(move.at, move.eye); sharp = move.sharp ? along(move.sharp, move.eye) : at;
  };
  const queue = () => (r as unknown as { backend: { device?: GPUDevice } }).backend.device?.queue.onSubmittedWorkDone();
  const NOWHERE = new THREE.Vector3(0, -60, 0);
  let blind = false;
  const step = (sec: number, dt: number) => {
    aim(sec); time += dt; cove.player.copy(NOWHERE); cove.flow = 0; pipe.post.fstop.value = shot.fstop; pipe.post.ev.value = shot.ev ?? 0;
    pipe.begin(dt, time); cove.update(dt); r.info.reset(); if (!blind) pipe.render(dt, shown);
  };

  const film: Film = {
    path(k) { set(k); return Array.from({ length: count(shot) }, (_, i) => { aim(i / FPS); return [...cam.position.toArray(), ...cam.getWorldDirection(new THREE.Vector3()).toArray(), cam.fov]; }); },
    shots: SHOTS.map((s) => ({ name: s.name, frames: count(s) })),
    async open(k, from = 0, settle = 96) {
      set(k); frame = from;
      pipe.post.reset();
      for (let i = 0; i < (shot.lead ?? 0) * 10; i++) { step(from / FPS, 0.1); if (i % 4 === 3) await queue(); }
      for (let i = 0; i < settle; i++) { step(from / FPS, 1 / FPS); if (i % 4 === 3) await queue(); }
      // The last moments at the real step, so nothing changes pace on the first frame.
      for (let i = 0; i < 3 * steps; i++) { step(from / FPS, 1 / FPS / steps); if (i % 4 === 3) await queue(); }
    },
    async sound(k) {
      blind = true;
      const RATE = 48000, SETTLE = 96, before = (SETTLE + 3) / FPS, n = count(SHOTS[k]), c = new OfflineAudioContext(2, Math.round((before + n / FPS) * RATE), RATE);
      set(k); for (let i = 0; i < (shot.lead ?? 0) * 10; i++) { step(0, 0.1); if (i % 4 === 3) await queue(); }
      await cove.sound.record(c);
      const tick = (i: number) => {
        if (i < SETTLE) step(0, 1 / FPS);
        else if (i < SETTLE + 3) for (let j = 0; j < steps; j++) step(0, 1 / FPS / steps);
        else { const f = i - SETTLE - 3; for (let j = 0; j < steps; j++) step(f / FPS + moment(j), j ? moment(j) - moment(j - 1) : 1 / FPS - moment(steps - 1)); }
      };
      let broke: unknown = null;
      const at = (i: number) => { void c.suspend(i / FPS).then(async () => { try { tick(i); if (i % 4 === 3) await queue(); if (i + 1 < SETTLE + 3 + n) at(i + 1); } catch (e) { broke = e; } await c.resume(); }); };
      at(0);
      const b = await c.startRendering(); if (broke) throw broke;
      return [0, 1].map((ch) => b.getChannelData(ch).slice(Math.round(before * RATE)));
    },
    async next() {
      wipe.render(r, sum);
      for (let i = 0; i < steps; i++) { step(frame / FPS + moment(i), i ? moment(i) - moment(i - 1) : 1 / FPS - moment(steps - 1)); if (i < open) add.render(r, sum); }
      tick.value = frame + 1; develop.render(r, print); frame++;
      const px = await r.readRenderTargetPixelsAsync(print, 0, 0, W, H);
      return new Uint8Array(px.buffer, px.byteOffset, px.byteLength);
    },
  };
  return (window.__film = film);
}
