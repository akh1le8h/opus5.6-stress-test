// Volumetric clouds: ray-marched cumulus shaped by Perlin-Worley noise, plus a thin sheet of cirrus above.
// Marched at half resolution with a new jitter each frame and accumulated by view direction.
import * as THREE from 'three/webgpu';
import {
  Break, clamp, dot, exp, float, Fn, If, int, ivec2, length, Loop, max, min, mix, normalize, pow, saturate, select, smoothstep, sqrt, texture,
  texture3D, textureLoad, uniform, uv, vec2, vec3, vec4, type N,
} from '../gfx/tsl';
import { makeRT3D, Pass, PingPong, type Renderer, type RT } from '../gfx/pass';
import { U } from '../gfx/frame';
import { gnoise3, ign, worley3 } from '../gfx/noise';
import { noiseLod } from '../gfx/noisetex';
import { isSky, project, viewRay } from '../gfx/screen';
import { E_SUN, RG, type Atmosphere } from './atmosphere';

const LOW = 1.15, HIGH = 3.1, CIRRUS = 8.5; // km
const SHAPE = 128, DETAIL = 32;

export class Clouds {
  private readonly shape = makeRT3D(SHAPE, SHAPE, SHAPE, { type: THREE.UnsignedByteType, format: THREE.RedFormat, wrap: 'repeat', name: 'cloud.shape' });
  readonly detail = makeRT3D(DETAIL, DETAIL, DETAIL, { type: THREE.UnsignedByteType, format: THREE.RedFormat, wrap: 'repeat', name: 'cloud.detail' });
  private readonly acc: PingPong;
  private readonly hist: N;
  private readonly out: N;
  private readonly pass: Pass;
  private readonly res = uniform(new THREE.Vector2(1, 1)) as N;
  private readonly fresh = uniform(1) as N;
  /** Cloud amount 0..1. */
  readonly cover = uniform(0.53) as N;
  readonly drift = uniform(0) as N;

  constructor(private readonly atm: Atmosphere, linZ: RT, steps: number) {
    this.acc = PingPong.make(2, 2, { name: 'clouds' });
    this.hist = texture(this.acc.read.texture);
    this.out = texture(this.acc.read.texture);
    this.pass = new Pass('clouds', Fn(() => {
      const q = uv().toVar(), ray = viewRay(q), d = normalize(ray).toVar();
      const z = textureLoad(linZ.texture, ivec2(q.mul(U.res))).x;
      const o = vec4(0, 0, 0, 1).toVar();
      If(isSky(z).and(d.y.greaterThan(-0.03)), () => {
        o.assign(this.march(d, ign(q.mul(this.res), U.frame.mod(64)), steps, 6));
        const p = project(U.prevViewProj, vec4(U.camPos.add(d.mul(20000)), 1));
        const old = this.clear(this.hist, p.uv, false).toVar();
        const lost = p.uv.x.lessThan(0).or(p.uv.x.greaterThan(1)).or(p.uv.y.lessThan(0)).or(p.uv.y.greaterThan(1)).or(old.w.greaterThan(1.5));
        o.assign(mix(old, o, select(lost, float(1), max(this.fresh, 0.06))));
      }).Else(() => { o.assign(vec4(0, 0, 0, 2)); });
      return o;
    })());
  }

  bake(r: Renderer) {
    const z = uniform(0) as N;
    const fbmW = (p: N, f: number): N => {
      const w = (k: number) => float(1).sub(sqrt(worley3(p.mul(f * k), float(f * k))).mul(1.15)).clamp(0, 1);
      return w(1).mul(0.625).add(w(2).mul(0.25)).add(w(4).mul(0.125));
    };
    const shape = new Pass('cloud.shape', Fn(() => {
      const p = vec3(uv(), z).toVar();
      const per = gnoise3(p.mul(4), float(4)).mul(0.55).add(gnoise3(p.mul(8), float(8)).mul(0.28)).add(gnoise3(p.mul(16), float(16)).mul(0.17)).mul(0.62).add(0.5).toVar();
      const w = fbmW(p, 4).toVar();
      // Perlin gives connected masses, inverted Worley the billows.
      const pw = per.sub(w.sub(1).negate().mul(0.0)).mul(0.55).add(w.mul(0.62)).toVar();
      const hf = fbmW(p.add(0.37), 8);
      return vec4(saturate(pw.sub(float(1).sub(hf).mul(0.24)).mul(1.35)), 0, 0, 1);
    })());
    for (let i = 0; i < SHAPE; i++) { z.value = (i + 0.5) / SHAPE; shape.render(r, this.shape as unknown as RT, i); }
    const det = new Pass('cloud.detail', Fn(() => vec4(fbmW(vec3(uv(), z), 3), 0, 0, 1))());
    for (let i = 0; i < DETAIL; i++) { z.value = (i + 0.5) / DETAIL; det.render(r, this.detail as unknown as RT, i); }
    shape.dispose(); det.dispose();
  }

  /**
   * Cloud density at a point given in km relative to the camera's ground point; `h` is altitude in km.
   * `raw` is the smooth body before erosion: positive wherever there may be cloud.
   */
  private density(p: N, h: N, detail: 'raw' | 'soft' | 'fine'): N {
    const k = h.sub(LOW).div(HIGH - LOW).toVar();
    const wind = vec2(this.drift, this.drift.mul(-0.36));
    const xz = p.xz.add(wind);
    const w1 = noiseLod(xz.div(31).add(vec2(0.13, 0.41)), float(1)), w2 = noiseLod(xz.div(9.5).add(vec2(0.63, 0.2)), float(1));
    // Fields of cloud with open sky between, denser towards the horizon in the south-west.
    const cov = smoothstep(0.3, 0.72, w1.x).mul(0.68).add(w2.y.mul(0.36)).add(this.cover.sub(0.5).mul(0.8)).toVar();
    // The evening sun goes down through a gap: this is the sky the picture needs.
    const az = normalize(xz.add(vec2(0.001, 0))).dot(vec2(-0.93, -0.36));
    cov.subAssign(smoothstep(0.72, 0.98, az).mul(smoothstep(3, 9, length(xz))).mul(0.3));
    const top = mix(float(0.35), float(1), smoothstep(0.42, 0.75, cov)).toVar();
    // Flat bases, domed tops.
    const prof = smoothstep(0, 0.07, k).mul(smoothstep(top, top.mul(0.25), k)).toVar();
    const s = texture3D(this.shape.texture as N, vec3(xz.x, h, xz.y).div(5.6)).level(0).x;
    const base = s.mul(prof).sub(float(1).sub(smoothstep(0.34, 0.8, cov).mul(0.86))).toVar();
    // Billows a few hundred metres across, pushed out of the main mass.
    const mid = texture3D(this.detail.texture as N, vec3(xz.x, h.mul(1.15), xz.y).div(2.3).add(0.31)).level(0).x.toVar();
    base.addAssign(mid.sub(0.52).mul(0.62).mul(smoothstep(-0.12, 0.08, base)).mul(smoothstep(0.0, 0.2, k)));
    // Smaller heads budding from the big ones.
    const bud = texture3D(this.detail.texture as N, vec3(xz.x.sub(xz.y.mul(0.3)), h.mul(1.1), xz.y.add(xz.x.mul(0.3))).div(1.02).add(0.57)).level(0).x.toVar();
    base.addAssign(bud.sub(0.5).mul(0.42).mul(smoothstep(0.0, 0.14, base)).mul(smoothstep(0.02, 0.2, k)));
    if (detail === 'raw') return base;
    if (detail === 'soft') return smoothstep(0.03, 0.3, base).mul(base.mul(0.8).add(0.3));
    const out = float(0).toVar();
    If(base.greaterThan(0), () => {
      const d = texture3D(this.detail.texture as N, vec3(xz.x, h.sub(this.drift.mul(0.3)), xz.y).div(0.62)).level(0).x;
      const d2 = texture3D(this.detail.texture as N, vec3(xz.y, h, xz.x).div(0.171)).level(0).x;
      const d3 = texture3D(this.detail.texture as N, vec3(xz.x.add(xz.y), h, xz.y.sub(xz.x)).div(0.067)).level(0).x;
      // Wisps below, cauliflower above.
      const dd = d.mul(0.5).add(d2.mul(0.33)).add(d3.mul(0.17)).sub(0.5).mul(1.45).add(0.5).clamp(0, 1).toVar();
      const er = mix(dd, dd.oneMinus(), smoothstep(0.04, 0.22, k));
      // The threshold sits a little above zero, or erosion leaves the sky littered with crumbs.
      out.assign(smoothstep(0.045, 0.12, base.sub(er.mul(0.56).mul(smoothstep(0.95, 0.0, base)))).mul(base.mul(0.8).add(0.35)));
    });
    return out;
  }

  /** (radiance, transmittance) of the clouds along a direction. */
  march(d: N, rnd: N, steps: number, lightSteps: number): N {
    return Fn(() => {
      const o = vec4(0, 0, 0, 1).toVar();
      const L = U.lightDir, r0 = float(RG + 0.002);
      const dist = (h: number): N => {
        const b = d.y.mul(r0), R = RG + h;
        return b.negate().add(sqrt(max(b.mul(b).add(float(R * R).sub(r0.mul(r0))), 0)));
      };
      const t0 = dist(LOW).toVar(), t1 = min(dist(HIGH), t0.add(26)).toVar();
      const cs = dot(d, L).toVar();
      const hg = (g: number): N => float((1 - g * g) / (4 * Math.PI)).div(pow(float(1 + g * g).sub(cs.mul(2 * g)), 1.5));
      const sunUp = U.sunDir.y.greaterThan(-0.09);
      const E = select(sunUp, this.atm.sunT(float(RG + 2.1), U.sunDir.y).mul(E_SUN), U.moonColor).toVar();
      const Ls = select(sunUp, U.sunDir, U.moonDir).toVar();
      const skyTop = this.atm.skySoft(vec3(0, 1, 0)).toVar(), skyLow = this.atm.skySoft(normalize(vec3(d.x, 0.08, d.z))).toVar();
      const fade = smoothstep(75, 30, t0).toVar();
      If(fade.greaterThan(0), () => {
        // Long strides through clear air; on meeting cloud, back up and go in small steps, so edges stay crisp.
        const T = float(1).toVar(), S = vec3(0).toVar(), seen = float(0).toVar(), wsum = float(1e-4).toVar();
        const stride = t1.sub(t0).div(steps * 0.42).toVar(), t = t0.add(stride.mul(rnd)).toVar(), near = float(0).toVar(), miss = float(0).toVar();
        Loop({ start: int(0), end: int(steps), type: 'int', condition: '<', name: 'cs' }, () => {
          If(t.greaterThan(t1), () => { Break(); });
          const p = d.mul(t).toVar(), h = length(p.add(vec3(0, r0, 0))).sub(RG).toVar();
          If(near.lessThan(0.5), () => {
            If(this.density(p, h, 'raw').greaterThan(0), () => { near.assign(1); miss.assign(0); t.subAssign(stride.mul(rnd.mul(0.25).add(0.75))); t.assign(max(t, t0)); }).Else(() => { t.addAssign(stride); });
          }).Else(() => {
            const dt = clamp(t.mul(0.0042), 0.016, 0.085).mul(120 / Math.max(steps, 60)).toVar();
            const den = this.density(p, h, 'fine').toVar();
            If(den.greaterThan(0.002), () => {
              miss.assign(0);
              const tau = float(0).toVar();
              Loop({ start: int(0), end: int(lightSteps), type: 'int', condition: '<', name: 'cl' }, ({ cl }: N) => {
                const f = float(cl).add(0.6).div(lightSteps), l = f.mul(f).mul(1.5);
                const lp = p.add(Ls.mul(l)).toVar();
                const lh = length(lp.add(vec3(0, r0, 0))).sub(RG);
                tau.addAssign(this.density(lp, lh, 'soft').mul(float(2 * 1.5).div(lightSteps).mul(f)));
              });
              // The next few dozen metres in full detail: billows shade each other.
              const q1 = p.add(Ls.mul(0.045)), q2 = p.add(Ls.mul(0.13));
              const close = this.density(q1, length(q1.add(vec3(0, r0, 0))).sub(RG), 'fine').mul(0.06).add(this.density(q2, length(q2.add(vec3(0, r0, 0))).sub(RG), 'fine').mul(0.1));
              const k = h.sub(LOW).div(HIGH - LOW);
              const sig = den.mul(62).toVar();
              // Three octaves approximate light bouncing many times inside the cloud (Wrenninge).
              const od = tau.mul(30).add(close.mul(26)).toVar();
              const direct = exp(od.negate()).mul(hg(0.72).mul(0.8).add(hg(-0.18).mul(0.2)))
                .add(exp(od.mul(-0.3)).mul(0.6).mul(hg(0.42)))
                .add(exp(od.mul(-0.1)).mul(0.46).mul(1 / (4 * Math.PI)));
              const amb = mix(skyLow.mul(0.55), skyTop.mul(1.1), smoothstep(0, 0.8, k)).mul(exp(den.mul(-2.4)).mul(0.6).add(0.3)).mul(0.52);
              const s = E.mul(direct).mul(1.9).add(amb).toVar();
              const Ts = exp(sig.mul(dt).negate()).toVar();
              S.addAssign(T.mul(Ts.oneMinus()).mul(s));
              seen.addAssign(t.mul(T.mul(Ts.oneMinus()))); wsum.addAssign(T.mul(Ts.oneMinus()));
              T.mulAssign(Ts);
            }).Else(() => { miss.addAssign(1); If(miss.greaterThan(9), () => { near.assign(0); }); });
            t.addAssign(dt);
          });
          If(T.lessThan(0.012), () => { T.assign(0); Break(); });
        });
        // Air between us and the cloud.
        const air = exp(seen.div(wsum).mul(-0.021)).toVar();
        const a = T.oneMinus().mul(fade).toVar();
        S.assign(S.mul(air).mul(fade).add(this.atm.sky(d).mul(a).mul(air.oneMinus())));
        o.assign(vec4(S, a.oneMinus()));
      });

      // Cirrus: ice fibres combed out by high winds.
      const tc = dist(CIRRUS).toVar(), pc = d.xz.mul(tc).add(vec2(this.drift.mul(2.2), this.drift.mul(-1.1))).toVar();
      // Bent only gently: strong bending marbles the fibres into whorls no wind makes.
      const warp = noiseLod(pc.div(110), float(3)).xy.sub(0.5).mul(9).toVar();
      const rot = vec2(pc.x.mul(0.86).add(pc.y.mul(0.5)), pc.y.mul(0.86).sub(pc.x.mul(0.5))).add(warp).toVar();
      const f1 = noiseLod(vec2(rot.x.div(92), rot.y.div(17)), float(0)).x, f2 = noiseLod(vec2(rot.x.div(41), rot.y.div(4.6)).add(0.3), float(0)).z, f3 = noiseLod(vec2(rot.x.div(15), rot.y.div(1.7)).add(0.7), float(0)).z;
      const patch_ = smoothstep(0.42, 0.68, noiseLod(pc.div(117).add(0.21), float(0)).y);
      const c = saturate(smoothstep(0.42, 0.85, f1.mul(0.6).add(f2.mul(0.42)).add(f3.mul(0.18)).sub(0.08)).mul(patch_)).mul(smoothstep(0.015, 0.14, d.y)).toVar();
      const Eh = select(sunUp, this.atm.sunT(float(RG + CIRRUS), U.sunDir.y).mul(E_SUN), U.moonColor);
      const ice = Eh.mul(hg(0.62).mul(0.7).add(0.055)).mul(0.75).add(skyTop.mul(0.22));
      const ca = c.mul(0.62).toVar();
      const air2 = exp(tc.mul(-0.011));
      const col = ice.mul(air2).add(this.atm.sky(d).mul(air2.oneMinus()));
      o.assign(vec4(o.xyz.add(col.mul(ca).mul(o.w)), o.w.mul(ca.oneMinus())));
      return o;
    })();
  }

  /**
   * Smooth lookup that counts only texels which saw sky. Mixing in the others would thin the cloud next to every
   * object and give it a pale rim. Returns w = 2 where nothing near saw sky; `wide` looks a little further.
   */
  private clear(tex: N, q: N, wide: boolean): N {
    const p = q.mul(this.res).sub(0.5).toVar(), b = p.floor().toVar(), f = p.sub(b).toVar(), hi = this.res.sub(1), s = vec4(0).toVar(), w = float(0).toVar(), e = 0.0002;
    const take = (x: number, y: number, k: N) => { const t = textureLoad(tex, ivec2(clamp(b.add(vec2(x, y)), vec2(0), hi))).toVar(), g = select(t.w.lessThan(1.5), k, float(0)).toVar(); s.addAssign(t.mul(g)); w.addAssign(g); };
    take(0, 0, f.x.oneMinus().mul(f.y.oneMinus()).add(e)); take(1, 0, f.x.mul(f.y.oneMinus()).add(e)); take(0, 1, f.x.oneMinus().mul(f.y).add(e)); take(1, 1, f.x.mul(f.y).add(e));
    if (wide) If(w.lessThan(e * 0.5), () => { for (const [x, y] of [[-1, 0], [2, 0], [-1, 1], [2, 1], [0, -1], [1, -1], [0, 2], [1, 2], [-2, 0], [3, 1], [0, 3], [1, -2]]) take(x, y, float(1)); });
    return select(w.greaterThan(0), s.div(max(w, 1e-6)), vec4(0, 0, 0, 2));
  }

  /** Accumulated clouds at a screen position. */
  screen(q: N): N { return Fn(() => { const c = this.clear(this.out, q, true).toVar(); return vec4(c.xyz, min(c.w, 1)); })(); }

  setSize(w: number, h: number) {
    this.acc.setSize(w, h);
    this.res.value.set(w, h);
  }

  /** `rush` 0..1: how much of the old light to forget, when the hour is being changed by hand. */
  update(r: Renderer, dt: number, rush: number) {
    this.drift.value += dt * 0.0062;
    this.fresh.value = rush;
    this.hist.value = this.acc.read.texture;
    this.pass.render(r, this.acc.write);
    this.acc.swap();
    this.out.value = this.acc.read.texture;
  }
}
void clamp;
