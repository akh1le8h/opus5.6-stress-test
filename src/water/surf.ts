// Shallow-water simulation of the cove, 10 cm cells. Swell enters from the open sea, slows and steepens
// over the shoaling sand, breaks into bores, runs up the beach and drains back, flowing around the rocks.
//
// Scheme: finite volumes with MUSCL reconstruction, hydrostatic reconstruction at the faces (Audusse 2004,
// so a flat sea over any bottom stays exactly flat), HLL fluxes and two-stage Runge-Kutta.
//   state  (depth h, momentum hu, hv, bed elevation)
//   foam   (foam, wetness, advected texture offset xz)
//   view   (surface height, slope x, slope z, depth), smooth enough to shade
import * as THREE from 'three/webgpu';
import {
  abs, clamp, cos, dot, exp, float, floor, Fn, fract, If, int, ivec2, length, max, min, mix, pow, select, sign, smoothstep, sqrt, step,
  texture, textureLoad, uniform, uv, vec2, vec3, vec4, type N,
} from '../gfx/tsl';
import { makeRT, Pass, PingPong, type Renderer, type RT } from '../gfx/pass';
import { gnoise2 } from '../gfx/noise';
import { SURF } from '../world/layout';
import { noiseTex } from '../gfx/noisetex';
import { foamTex } from './foam';

const G = 9.81;
const DT = 1 / 150;
/** Incoming swell: period (s), amplitude (m), heading (radians from +x), phase. */
const SWELL: [number, number, number, number][] = [
  [6.4, 0.046, -0.1, 0.4], [5.1, 0.036, 0.07, 2.1], [4.0, 0.028, -0.2, 4.4], [3.1, 0.021, 0.16, 1.2], [2.35, 0.013, -0.02, 5.3], [8.7, 0.022, 0.02, 3.0],
];

/** Height of the undisturbed swell on the CPU, for sound. */
export function swellAt(x: number, z: number, t: number): number {
  let s = 0;
  for (const [T, a, dir, ph] of SWELL) { const w = (2 * Math.PI) / T, c = Math.sqrt(G * 2.35); s += a * Math.cos(x * (w / c) * Math.cos(dir) + z * (w / c) * Math.sin(dir) - t * w + ph); }
  return s;
}

export class Surf {
  readonly cell: number;
  private readonly rt: RT[];
  private readonly bed: RT;
  private readonly foamRT: PingPong;
  private readonly viewRT: RT;
  private readonly tA: N;
  private readonly tB: N;
  private readonly tFoam: N;
  /** (surface, slope x, slope z, depth) */
  readonly view: N;
  /** (foam, wetness, offset x, offset z) */
  readonly foam: N;
  private readonly clock = uniform(0) as N;
  private readonly frameDt = uniform(1 / 60) as N;
  private readonly p1: Pass;
  private readonly p2: Pass;
  private readonly pFoam: Pass;
  private readonly pView: Pass;
  private owed = 0;
  private cur = 0;

  constructor(readonly n: number, foamRes: number, private readonly groundHeight: (xz: N) => N) {
    this.cell = SURF.size / n;
    const f32 = { type: THREE.FloatType, filter: 'nearest' as const };
    this.rt = [0, 1, 2].map((i) => makeRT(n, n, { ...f32, name: `surf.${i}` }));
    this.bed = makeRT(n, n, { ...f32, name: 'surf.bed' });
    this.foamRT = PingPong.make(foamRes, foamRes, { name: 'surf.foam' });
    this.viewRT = makeRT(n, n, { name: 'surf.view' });
    this.tA = texture(this.rt[0].texture);
    this.tB = texture(this.rt[1].texture);
    this.tFoam = texture(this.foamRT.read.texture);
    this.view = texture(this.viewRT.texture);
    this.foam = texture(this.foamRT.read.texture);

    this.p1 = new Pass('surf.a', Fn(() => this.euler(this.tA))());
    this.p2 = new Pass('surf.b', Fn(() => {
      const e = this.euler(this.tB);
      const o = textureLoad(this.tA, this.px());
      return vec4(e.xyz.add(o.xyz).mul(0.5), o.w);
    })());
    this.pFoam = new Pass('surf.foam', this.foamStep());
    this.pView = new Pass('surf.view', this.viewStep());
  }

  /** Seconds of sea that have passed. */
  get now() { return this.clock.value as number; }

  private px(): N { return ivec2(uv().mul(this.n)); }

  /** Undisturbed swell at a point: (elevation, velocity x, velocity z). */
  swell(xz: N, t: N): N {
    let s: N = vec3(0);
    for (const [T, a, dir, ph] of SWELL) {
      const w = (2 * Math.PI) / T, c = Math.sqrt(G * 2.35), dx = Math.cos(dir), dz = Math.sin(dir);
      const e = cos(xz.x.mul((w / c) * dx).add(xz.y.mul((w / c) * dz)).sub(t.mul(w)).add(ph)).mul(a);
      s = s.add(vec3(e, e.mul(dx * Math.sqrt(G / 2.35)), e.mul(dz * Math.sqrt(G / 2.35))));
    }
    return s;
  }

  /** One explicit step for the texel being drawn. */
  private euler(src: N): N {
    const px = this.px().toVar(), hi = ivec2(this.n - 1);
    const rd = (x: number, y: number) => textureLoad(src, clamp(px.add(ivec2(x, y)), ivec2(0), hi));
    // Primitive form: depth, surface, velocity along x, velocity along z.
    const prim = (s: N): N => {
      const inv = s.x.mul(2).div(s.x.mul(s.x).add(max(s.x.mul(s.x), 2.5e-5)));
      return vec4(s.x, s.x.add(s.w), s.y.mul(inv), s.z.mul(inv)).toVar();
    };
    const c0 = rd(0, 0).toVar(), c = prim(c0);
    const W = prim(rd(-1, 0)), E = prim(rd(1, 0)), WW = prim(rd(-2, 0)), EE = prim(rd(2, 0));
    const N1 = prim(rd(0, -1)), S = prim(rd(0, 1)), NN = prim(rd(0, -2)), SS = prim(rd(0, 2));
    // Limited slopes, switched off next to dry ground.
    const slope = (l: N, m: N, r: N): N => {
      const a = m.sub(l).toVar(), b = r.sub(m).toVar();
      const wet = step(0.004, min(l.x, min(m.x, r.x)));
      return sign(a).add(sign(b)).mul(0.5).mul(min(abs(a), abs(b))).mul(wet).mul(0.5).toVar();
    };
    const sW = slope(WW, W, c), sC = slope(W, c, E), sE = slope(c, E, EE);
    const tN = slope(NN, N1, c), tC = slope(N1, c, S), tS = slope(c, S, SS);

    /** Flux through a face between states l and r; `n`, `t` pick normal and transverse velocity. */
    const face = (l: N, r: N, alongX: boolean) => {
      const un = (q: N) => (alongX ? q.z : q.w), ut = (q: N) => (alongX ? q.w : q.z);
      const zl = l.y.sub(l.x), zr = r.y.sub(r.x), z = max(zl, zr).toVar();
      const hl = max(l.y.sub(z), 0).toVar(), hr = max(r.y.sub(z), 0).toVar();
      const ul = un(l), ur = un(r);
      const cl = sqrt(hl.mul(G)).toVar(), cr = sqrt(hr.mul(G)).toVar();
      const sl = min(select(hl.greaterThan(0), ul.sub(cl), ur.sub(cr.mul(2))), select(hr.greaterThan(0), ur.sub(cr), ul.sub(cl))).toVar();
      const sr = max(select(hr.greaterThan(0), ur.add(cr), ul.add(cl.mul(2))), select(hl.greaterThan(0), ul.add(cl), ur.add(cr))).toVar();
      const fl = vec2(hl.mul(ul), hl.mul(ul).mul(ul).add(hl.mul(hl).mul(G / 2))), fr = vec2(hr.mul(ur), hr.mul(ur).mul(ur).add(hr.mul(hr).mul(G / 2)));
      const mid = fl.mul(sr).sub(fr.mul(sl)).add(vec2(hr.sub(hl), hr.mul(ur).sub(hl.mul(ul))).mul(sl.mul(sr))).div(max(sr.sub(sl), 1e-5));
      const f = select(sl.greaterThanEqual(0), fl, select(sr.lessThanEqual(0), fr, mid)).toVar();
      const ft = f.x.mul(select(f.x.greaterThan(0), ut(l), ut(r)));
      return { m: f.x, n: f.y, t: ft, pl: l.x.mul(l.x).sub(hl.mul(hl)).mul(G / 2), pr: r.x.mul(r.x).sub(hr.mul(hr)).mul(G / 2) };
    };
    const cW = c.sub(sC).toVar(), cE = c.add(sC).toVar(), cN = c.sub(tC).toVar(), cS = c.add(tC).toVar();
    const fW = face(W.add(sW).toVar(), cW, true), fE = face(cE, E.sub(sE).toVar(), true);
    const fN = face(N1.add(tN).toVar(), cN, false), fS = face(cS, S.sub(tS).toVar(), false);
    const k = DT / this.cell;
    const bedX = cW.x.add(cE.x).mul(0.5 * G).mul(cE.y.sub(cE.x).sub(cW.y.sub(cW.x)));
    const bedZ = cN.x.add(cS.x).mul(0.5 * G).mul(cS.y.sub(cS.x).sub(cN.y.sub(cN.x)));
    const h = c0.x.sub(fE.m.sub(fW.m).add(fS.m).sub(fN.m).mul(k)).toVar();
    const hu = c0.y.sub(fE.n.add(fE.pl).sub(fW.n.add(fW.pr)).add(fS.t).sub(fN.t).add(bedX).mul(k));
    const hv = c0.z.sub(fS.n.add(fS.pl).sub(fN.n.add(fN.pr)).add(fE.t).sub(fW.t).add(bedZ).mul(k));
    const m = vec2(hu, hv).toVar(), B = c0.w;

    // Drag of the sand (Manning), and a little water soaks in above the waterline.
    const sp = length(m).div(max(h, 0.002));
    m.divAssign(float(1).add(sp.mul(DT * G * 0.024 * 0.024).div(pow(max(h, 0.002), 4 / 3))));
    h.subAssign(step(-0.03, B).mul(DT * 0.0011));

    // Open boundary: near the edges the state is drawn towards the undisturbed swell.
    const xz = vec2(px).add(0.5).mul(this.cell).add(vec2(SURF.x0, SURF.z0)).toVar();
    const zEdge = min(xz.y.sub(SURF.z0), float(SURF.z0 + SURF.size).sub(xz.y));
    const pull = max(smoothstep(9, 0.5, xz.x.sub(SURF.x0)), smoothstep(3.5, 0.3, zEdge)).mul(smoothstep(-0.25, -0.7, B)).toVar();
    If(pull.greaterThan(0), () => {
      const s = this.swell(xz, this.clock).toVar();
      const ht = max(s.x.sub(B), 0);
      const a = pull.mul(pull).mul(DT * 9);
      h.assign(mix(h, ht, a));
      m.assign(mix(m, s.yz.mul(ht), a));
    });
    const wet = step(2e-5, h);
    const v = length(m).div(max(h, 1e-4));
    m.mulAssign(min(float(1), float(5).div(max(v, 1e-3))));
    return vec4(max(h, 0).mul(wet), m.mul(wet), B);
  }

  private foamStep(): N {
    return Fn(() => {
      const q = uv().toVar(), xz = q.mul(SURF.size).toVar();
      const g = q.mul(this.n).sub(0.5).toVar(), i = floor(g).toVar(), f = fract(g).toVar(), hi = ivec2(this.n - 1);
      const rd = (x: number, y: number) => textureLoad(this.tA, clamp(ivec2(i).add(ivec2(x, y)), ivec2(0), hi)).toVar();
      const a = rd(0, 0), b = rd(1, 0), c = rd(0, 1), d = rd(1, 1);
      const s = mix(mix(a, b, f.x), mix(c, d, f.x), f.y).toVar();
      const h = s.x.toVar();
      const vel = (t: N): N => t.yz.mul(t.x).mul(2).div(t.x.mul(t.x).add(max(t.x.mul(t.x), 2.5e-5)));
      const v = vel(s).toVar();
      const va = vel(a), vb = vel(b), vc = vel(c), vd = vel(d);
      const div = vb.x.add(vd.x).sub(va.x).sub(vc.x).add(vc.y).add(vd.y).sub(va.y).sub(vb.y).mul(0.5).div(this.cell).toVar();
      const wl = (t: N): N => t.x.add(t.w);
      const steep = length(vec2(wl(b).add(wl(d)).sub(wl(a)).sub(wl(c)), wl(c).add(wl(d)).sub(wl(a)).sub(wl(b)))).mul(0.5).div(this.cell).mul(step(0.012, min(min(a.x, b.x), min(c.x, d.x)))).toVar();
      const speed = length(v).toVar();
      const isWet = smoothstep(0.0012, 0.004, h).toVar();
      const dt = this.frameDt;

      const old = this.tFoam.sample(q.sub(v.mul(dt).mul(isWet).div(SURF.size))).level(0).toVar();
      // Air is beaten in where water piles up on itself: bore fronts, run-up tongues, backwash against the next wave.
      const n = gnoise2(xz.mul(1.7).add(vec2(this.clock.mul(0.31), 0)), vec2(4096), float(3)).mul(0.5).add(0.5);
      const churn = smoothstep(0.7, 3.4, div.negate()).mul(smoothstep(0.1, 0.4, speed))
        .add(smoothstep(0.13, 0.42, steep).mul(smoothstep(0.25, 0.7, speed)).mul(0.8))
        .add(smoothstep(0.5, 1.5, speed).mul(smoothstep(0.09, 0.02, h)).mul(0.35)).mul(n.mul(0.9).add(0.45)).mul(isWet);
      // Nothing froths on bare rock; the white water is around it.
      const cliff = smoothstep(0.55, 1.3, length(vec2(b.w.add(d.w).sub(a.w).sub(c.w), c.w.add(d.w).sub(a.w).sub(b.w))).mul(0.5).div(this.cell)).toVar();
      const gain = churn.mul(dt).mul(2.6).mul(cliff.oneMinus());
      const life = mix(float(1.1), mix(float(2.4), float(1.7), smoothstep(0.12, 0.02, h)), isWet).mul(cliff.mul(-0.75).add(1));
      const foam = clamp(old.x.mul(exp(dt.div(life).negate())).add(gain), 0, 1.05);
      const wet = max(old.y.sub(dt.div(38)), isWet);
      // The pattern rides on the water and relaxes back before it can stretch.
      const off = old.zw.add(v.mul(dt).mul(isWet)).mul(exp(dt.mul(-0.33)));
      return vec4(foam, wet, off);
    })();
  }

  private viewStep(): N {
    return Fn(() => {
      const px = this.px().toVar(), hi = ivec2(this.n - 1);
      const rd = (x: number, y: number) => textureLoad(this.tA, clamp(px.add(ivec2(x, y)), ivec2(0), hi)).toVar();
      const c = rd(0, 0), w0 = c.x.add(c.w).toVar();
      const sum = float(0).toVar(), cnt = float(0).toVar();
      const nb = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => rd(x, y));
      // A film running off steep rock is shown as wet rock, not as a sheet of water.
      const steep = smoothstep(0.5, 1.1, length(vec2(nb[1].w.sub(nb[0].w), nb[3].w.sub(nb[2].w))).div(2 * this.cell));
      const dry = c.x.lessThan(mix(float(0.0012), float(0.07), steep)).toVar();
      nb.forEach((t, k) => { const m = step(0.0012, t.x).mul(k < 4 ? 1 : 0.5); sum.addAssign(t.x.add(t.w).mul(m)); cnt.addAssign(m); });
      // Dry cells carry the neighbouring water level on under the sand, which gives a clean edge.
      const ext = min(sum.div(max(cnt, 1e-3)), c.w.sub(0.002));
      const w = select(dry, select(cnt.greaterThan(0), ext, c.w.sub(0.03)), w0).toVar();
      const lvl = (t: N): N => select(t.x.lessThan(0.0012), w, t.x.add(t.w));
      const k = 1 / (2 * this.cell);
      const gx = lvl(nb[1]).sub(lvl(nb[0])).mul(k), gz = lvl(nb[3]).sub(lvl(nb[2])).mul(k);
      return vec4(w, clamp(gx, -1.5, 1.5), clamp(gz, -1.5, 1.5), c.x);
    })();
  }

  /** Records the sea floor: terrain plus whatever solid objects `solids` draws from above, then fills the cove. */
  init(r: Renderer, solids: RT | null) {
    const at = uv().mul(SURF.size).add(vec2(SURF.x0, SURF.z0));
    new Pass('surf.bed', Fn(() => {
      const b = this.groundHeight(at).toVar();
      if (solids) b.assign(max(b, texture(solids.texture, uv()).level(0).x));
      return vec4(max(b.negate(), 0), 0, 0, b);
    })()).render(r, this.bed);
    const copy = new Pass('surf.fill', Fn(() => textureLoad(texture(this.bed.texture), this.px()))());
    this.rt.forEach((t) => copy.render(r, t));
    const clear = new Pass('surf.clear', Fn(() => {
      const b = textureLoad(texture(this.bed.texture), ivec2(uv().mul(this.n))).w;
      return vec4(0, smoothstep(0.42, 0.1, b), 0, 0);
    })());
    clear.render(r, this.foamRT.read);
    clear.render(r, this.foamRT.write);
  }

  private stepOnce(r: Renderer) {
    const [a, b, c] = [0, 1, 2].map((i) => this.rt[(this.cur + i) % 3]);
    this.clock.value += DT;
    this.tA.value = a.texture;
    this.p1.render(r, b);
    this.tB.value = b.texture;
    this.p2.render(r, c);
    this.cur = (this.cur + 2) % 3;
    this.tA.value = c.texture;
  }

  /** Advances the water by `dt` seconds of real time. */
  update(r: Renderer, dt: number, maxSteps = 16) {
    this.owed = Math.min(this.owed + dt, maxSteps * DT);
    let sim = 0;
    while (this.owed >= DT) { this.stepOnce(r); this.owed -= DT; sim += DT; }
    if (sim > 0) {
      this.frameDt.value = sim;
      this.tFoam.value = this.foamRT.read.texture;
      this.pFoam.render(r, this.foamRT.write);
      this.foamRT.swap();
    }
    this.foam.value = this.foamRT.read.texture;
    this.pView.render(r, this.viewRT);
  }

  /** What the sea has done to a patch of sand: wetness, standing film, foam left stranded. */
  sand(xz: N, y: N): { wet: N; film: N; foam: N } {
    const f = this.foam.sample(this.mapUv(xz)).level(0).toVar(), v = this.view.sample(this.mapUv(xz)).level(0).toVar();
    const k = this.inside(xz).toVar();
    const shallow = smoothstep(0.006, 0.001, v.w).toVar();
    // Damp climbs a little beyond the last wave.
    const damp = smoothstep(0.62, 0.3, y.add(noiseTex(xz.div(1.3)).x.sub(0.5).mul(0.22))).mul(0.55);
    const wet = max(smoothstep(0.02, 0.75, f.y), damp);
    const film = smoothstep(0.88, 0.99, f.y).mul(k);
    const p = xz.sub(f.zw);
    const keep = foamTex(p.div(1.55)).x.mul(0.62).add(foamTex(p.yx.div(3.7).add(0.31)).x.mul(0.45));
    const left = smoothstep(float(1.0).sub(f.x), float(1.22).sub(f.x), keep).mul(smoothstep(0.08, 0.35, f.x)).mul(shallow).mul(k);
    return { wet: mix(smoothstep(0.55, 0.2, y), wet, k), film, foam: left.mul(0.85) };
  }

  /** Depth of a point below the water surface (negative above it). `n` steers the lookup off solid rock. */
  submersion(p: N, n: N): N {
    const xz = p.xz.add(n.xz.mul(0.16));
    const v = this.view.sample(this.mapUv(xz)).level(0).toVar();
    const k = this.inside(xz);
    const inside = select(v.w.greaterThan(0.002), v.x.sub(p.y), float(-1));
    return select(k.greaterThan(0.5), inside, p.y.negate());
  }

  /** World xz -> 0..1 in the simulated area. */
  mapUv(xz: N): N { return xz.sub(vec2(SURF.x0, SURF.z0)).div(SURF.size); }

  /** 1 inside the simulated area, fading to 0 at its seaward edges. */
  inside(xz: N): N {
    const q = this.mapUv(xz).toVar();
    const e = min(q.x, min(q.y, q.y.oneMinus())).mul(SURF.size);
    return smoothstep(0.6, 7, e).mul(step(q.x, 0.995));
  }
}
void dot; void int;
