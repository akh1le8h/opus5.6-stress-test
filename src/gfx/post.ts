// Camera model: temporal anti-aliasing, metering, bloom and film response.
import * as THREE from 'three/webgpu';
import {
  abs, clamp, dot, exp, exp2, float, floor, fn, Fn, fract, int, ivec2, length, log2, Loop, max, min, mix, pow, saturate, select,
  smoothstep, sqrt, texture, textureLoad, uniform, uv, vec2, vec3, vec4, mat3, type N,
} from './tsl';
import { makeRT, Pass, PingPong, type Renderer, type RT } from './pass';
import { U } from './frame';
import { project, worldFrom, pixel, isSky } from './screen';
import { luminance } from './brdf';
import { hash22 } from './noise';

const toYCoCg = (c: N): N => vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25)));
const fromYCoCg = (c: N): N => vec3(c.x.add(c.y).sub(c.z), c.x.add(c.z), c.x.sub(c.y).sub(c.z));

export interface PostOptions { bloomLevels: number; lens: boolean }

export class Post {
  readonly history: PingPong;
  readonly exposure = PingPong.make(1, 1, { type: THREE.FloatType, filter: 'nearest', name: 'exposure' });
  private readonly meterRT = makeRT(96, 54, { name: 'meter' });
  private readonly down: RT[] = [];
  private readonly up: RT[] = [];
  private readonly texHist: N;
  private readonly texExp: N;
  private readonly texIn: N;
  private readonly texResolved: N;
  private readonly pTaa: Pass;
  private readonly pMeter: Pass;
  private readonly pAdapt: Pass;
  private readonly pFinal: Pass;
  private readonly focusRT = PingPong.make(1, 1, { type: THREE.FloatType, filter: 'nearest', name: 'focus' });
  private readonly texFocus: N;
  private readonly cocRT: RT;
  private readonly bokehRT: RT;
  private readonly sharpRT: RT;
  private readonly pFocus: Pass;
  private readonly pCoc: Pass;
  private readonly pBokeh: Pass;
  private readonly pLens: Pass;
  /** Aperture (f-number) and manual focus distance; 0 focuses on whatever is in the middle. */
  readonly fstop = uniform(4) as N;
  readonly focus = uniform(0) as N;
  private readonly bloomPasses: { down: Pass; up: Pass | null }[] = [];

  /** Frames since the history was invalidated. */
  readonly age = uniform(0) as N;
  readonly adaptRate = uniform(1) as N;
  readonly ev = uniform(0) as N;
  readonly bloom = uniform(0.045) as N;
  readonly grain = uniform(1) as N;
  readonly aberration = uniform(1) as N;
  readonly vignette = uniform(1) as N;
  readonly sharpen = uniform(0.35) as N;
  readonly outRes = uniform(new THREE.Vector2(1, 1)) as N;

  lens = true;

  constructor(w: number, h: number, input: RT, linZ: RT, gbuffer: RT, opt: PostOptions) {
    this.lens = opt.lens;
    this.history = PingPong.make(w, h, { name: 'taa' });
    this.texHist = texture(this.history.read.texture);
    this.texResolved = texture(this.history.write.texture);
    this.texExp = texture(this.exposure.read.texture);
    this.texIn = texture(input.texture);
    const expNow = () => textureLoad(this.texExp, ivec2(0, 0)).x;

    // ------------------------------------------------------------------ temporal AA
    this.pTaa = new Pass('taa', Fn(() => {
      const q = uv().toVar(), p = pixel(q).toVar();
      const maxP = ivec2(U.res).sub(1);
      const E = expNow().toVar();
      const m1 = vec3(0).toVar(), m2 = vec3(0).toVar(), sum = vec3(0).toVar(), ws = float(0).toVar();
      const bz = float(1e9).toVar(), bp = p.toVar();
      const lo = vec3(1e9).toVar(), hi = vec3(-1e9).toVar();
      Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'oy' }, ({ oy }: N) => {
        Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'ox' }, ({ ox }: N) => {
          const s = clamp(p.add(ivec2(ox, oy)), ivec2(0), maxP).toVar();
          const raw = max(textureLoad(this.texIn, s).xyz, 0).mul(E).toVar();
          // Weigh by inverse luminance so single bright samples do not dominate.
          const c = toYCoCg(raw.div(luminance(raw).add(1))).toVar();
          m1.addAssign(c);
          m2.addAssign(c.mul(c));
          lo.assign(min(lo, c)); hi.assign(max(hi, c));
          const d = vec2(float(ox), float(oy)).sub(U.jitter);
          const w = exp(dot(d, d).mul(-2.2)).toVar();
          sum.addAssign(c.mul(w)); ws.addAssign(w);
          const z = textureLoad(linZ.texture, s).x.toVar();
          bp.assign(select(z.lessThan(bz), s, bp));
          bz.assign(min(bz, z));
        });
      });
      const cur = sum.div(ws).toVar();
      const mean = m1.div(9).toVar(), dev = sqrt(max(m2.div(9).sub(mean.mul(mean)), 0)).toVar();

      const bq = vec2(bp).add(0.5).mul(U.invRes).toVar();
      const wp = worldFrom(bq, bz).toVar();
      const a = project(U.viewProjClean, vec4(wp, 1)), b = project(U.prevViewProj, vec4(wp, 1));
      const water = textureLoad(this.texIn, bp).w;
      const obj = textureLoad(gbuffer.textures[2], bp).xy.mul(select(isSky(bz).or(water.lessThan(0.5)), float(0), float(1)));
      const vel = a.uv.sub(b.uv).add(obj).toVar();
      const hq = q.sub(vel).toVar();

      // Catmull-Rom history fetch (5 taps) keeps detail through resampling.
      const sp = hq.mul(U.res), tc = floor(sp.sub(0.5)).add(0.5).toVar(), f = sp.sub(tc).toVar();
      const w0 = f.mul(f.mul(f.mul(-0.5).add(1)).sub(0.5)), w1 = f.mul(f).mul(f.mul(1.5).sub(2.5)).add(1);
      const w2 = f.mul(f.mul(f.mul(-1.5).add(2)).add(0.5)), w3 = f.mul(f).mul(f.mul(0.5).sub(0.5));
      const w12 = w1.add(w2).toVar(), t12 = tc.add(w2.div(w12)).mul(U.invRes).toVar(), t0 = tc.sub(1).mul(U.invRes).toVar(), t3 = tc.add(2).mul(U.invRes).toVar();
      const H = (x: N, y: N) => this.texHist.sample(vec2(x, y)).level(0).xyz;
      const k0 = w12.x.mul(w0.y), k1 = w0.x.mul(w12.y), k2 = w12.x.mul(w12.y), k3 = w3.x.mul(w12.y), k4 = w12.x.mul(w3.y);
      const hs = H(t12.x, t0.y).mul(k0).add(H(t0.x, t12.y).mul(k1)).add(H(t12.x, t12.y).mul(k2)).add(H(t3.x, t12.y).mul(k3)).add(H(t12.x, t3.y).mul(k4))
        .div(k0.add(k1).add(k2).add(k3).add(k4));
      const hr = max(hs, 0).mul(E).toVar();
      const hist = toYCoCg(hr.div(luminance(hr).add(1))).toVar();

      const speed = length(vel.mul(U.res)).toVar();
      const g = mix(float(1.35), float(0.85), saturate(speed.mul(0.25)));
      const mn = max(mean.sub(dev.mul(g)), lo), mx = min(mean.add(dev.mul(g)), hi);
      // Clip towards the mean instead of clamping, which would shift hue.
      const ctr = mn.add(mx).mul(0.5), ext = max(mx.sub(mn).mul(0.5), 1e-5);
      const dv = hist.sub(ctr).toVar(), un = abs(dv.div(ext)), mu = max(un.x, max(un.y, un.z));
      const clipped = select(mu.greaterThan(1), ctr.add(dv.div(mu)), hist).toVar();

      const off = hq.x.lessThan(0).or(hq.x.greaterThan(1)).or(hq.y.lessThan(0)).or(hq.y.greaterThan(1));
      const base = max(float(0.055), float(1).div(this.age.add(1)));
      const alpha = select(off, float(1), clamp(base.add(speed.mul(0.004)), 0, 1));
      const y = fromYCoCg(mix(clipped, cur, alpha)).max(0).toVar();
      return vec4(y.div(max(float(1).sub(luminance(y)), 0.004)).div(E).min(60000), 1);
    })());

    // ------------------------------------------------------------------ lens blur
    this.texFocus = texture(this.focusRT.read.texture);
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    this.cocRT = makeRT(hw, hh, { name: 'dof.coc' });
    this.bokehRT = makeRT(hw, hh, { name: 'dof.bokeh' });
    this.sharpRT = makeRT(w, h, { name: 'dof.out' });
    this.pFocus = new Pass('focus', Fn(() => {
      // Nearest of a small cluster in the middle, eased like a hand on the focus ring.
      const s = float(0).toVar(), n = float(0).toVar();
      for (const [x, y] of [[0.5, 0.54], [0.47, 0.56], [0.53, 0.56], [0.5, 0.6], [0.5, 0.5]]) {
        const z = textureLoad(linZ.texture, ivec2(vec2(x, y).mul(U.res))).x.min(400);
        s.addAssign(float(1).div(z)); n.addAssign(1);
      }
      const target = select(this.focus.greaterThan(0), this.focus, n.div(s));
      const prev = textureLoad(this.texFocus, ivec2(0, 0)).x;
      return vec4(select(this.age.lessThan(2), target, mix(prev, target, this.adaptRate.mul(1.6).min(1))), 0, 0, 1);
    })());
    /** Signed circle of confusion in half-resolution pixels: negative in front of the focus plane. */
    const coc = (z: N): N => {
      const zf = textureLoad(this.texFocus, ivec2(0, 0)).x.max(0.25);
      const f = float(0.012).div(U.tanHalfFov);
      // Close up, a photographer stops down to keep the whole subject sharp.
      const stop = this.fstop.mul(clamp(float(3.2).div(zf), 1, 7));
      const c = f.mul(f).div(stop.mul(zf.sub(f).max(0.05))).mul(z.sub(zf)).div(z.max(0.05)).div(0.024).mul(U.res.y).mul(0.5);
      const lim = U.res.y.mul(0.011);
      return clamp(c, lim.negate(), lim);
    };
    this.pCoc = new Pass('dof.coc', Fn(() => {
      const q = uv().toVar(), t = U.invRes.mul(0.5);
      const c = this.texResolved.sample(q.add(t)).level(0).xyz.add(this.texResolved.sample(q.sub(t)).level(0).xyz).mul(0.5);
      const z = textureLoad(linZ.texture, ivec2(q.mul(U.res))).x;
      return vec4(c, coc(z));
    })());
    const cocTex = texture(this.cocRT.texture), bokehTex = texture(this.bokehRT.texture);
    this.pBokeh = new Pass('dof.bokeh', Fn(() => {
      const q = uv().toVar(), px = U.invRes.mul(2), c = cocTex.sample(q).level(0).toVar();
      const R = U.res.y.mul(0.011).toVar(), sum = c.xyz.toVar(), ws = float(1).toVar(), near = float(0).toVar();
      Loop({ start: int(1), end: int(49), type: 'int', condition: '<', name: 'bk' }, ({ bk }: N) => {
        const rad = sqrt(float(bk).div(48)).mul(R).toVar(), an = float(bk).mul(2.399963);
        const s = cocTex.sample(q.add(vec2(an.cos(), an.sin()).mul(rad).mul(px))).level(0).toVar();
        // A sample contributes if its own disc reaches this pixel; sharp ground must not leak over blur in front of it.
        const own = select(s.w.greaterThan(c.w.add(0.5)), min(abs(s.w), abs(c.w).max(0.0)), abs(s.w));
        const w = smoothstep(rad.sub(1.0), rad.add(0.5), own).div(own.mul(own).mul(0.06).add(1)).toVar();
        sum.addAssign(s.xyz.mul(w)); ws.addAssign(w);
        near.addAssign(select(s.w.lessThan(-0.7), smoothstep(rad.sub(1), rad.add(0.5), s.w.negate()), float(0)));
      });
      return vec4(sum.div(ws), saturate(near.div(16)));
    })());
    this.pLens = new Pass('dof', Fn(() => {
      const q = uv().toVar(), s = this.texResolved.sample(q).level(0).xyz, b = bokehTex.sample(q).level(0).toVar();
      const k = max(smoothstep(0.45, 1.6, abs(coc(textureLoad(linZ.texture, ivec2(q.mul(U.res))).x))), b.w);
      return vec4(mix(s, b.xyz, k), 1);
    })());

    // ------------------------------------------------------------------ metering
    this.pMeter = new Pass('meter', Fn(() => {
      const c = this.texResolved.sample(uv()).level(0).xyz;
      const l = max(luminance(c), 1e-6);
      return vec4(log2(l), c.x.div(max(c.x.add(c.z), 1e-7)), 0, 1);
    })());
    this.pAdapt = new Pass('adapt', Fn(() => {
      const s = float(0).toVar(), n = float(0).toVar(), warm = float(0).toVar();
      Loop({ start: int(0), end: int(27), type: 'int', condition: '<', name: 'my' }, ({ my }: N) => {
        Loop({ start: int(0), end: int(48), type: 'int', condition: '<', name: 'mx' }, ({ mx }: N) => {
          const m = textureLoad(this.meterRT.texture, ivec2(mx.mul(2), my.mul(2))).toVar(), l = m.x;
          const d = vec2(float(mx).div(48).sub(0.5), float(my).div(27).sub(0.56));
          // Centre-weighted, with highlights counting for less, like a matrix meter.
          const w = exp(dot(d, d).mul(-5)).add(0.12);
          s.addAssign(l.mul(w)); n.addAssign(w); warm.addAssign(m.y.mul(w));
        });
      });
      const L = s.div(n).toVar();
      // Night is meant to look like night: the darker the scene, the less the meter lifts it.
      // Bright sand and sky deserve to look bright: daylight is exposed a little over neutral.
      const key = mix(mix(float(-1.3), float(-2.0), smoothstep(0.7, -1.8, L)), float(-4.9), smoothstep(-1.5, -9.0, L));
      const target = clamp(key.sub(L), -6, 10.5).add(this.ev);
      const was = textureLoad(this.texExp, ivec2(0, 0)).toVar(), prev = log2(max(was.x, 1e-6));
      // White balance: takes some of the orange out of very warm light, as a camera would, and leaves the rest.
      const f = clamp(warm.div(n), 0.02, 0.98), ratio = f.div(f.oneMinus()), k = clamp(pow(max(ratio.div(1.45), 1), 0.24), 1, 1.5);
      return vec4(exp2(mix(prev, target, this.adaptRate)), mix(max(was.y, 1), k, this.adaptRate), 0, 1);
    })());

    // ------------------------------------------------------------------ bloom
    this.buildBloom(w, h, opt.bloomLevels);

    this.pFinal = new Pass('final', this.film());
    this.setSize(w, h);
  }

  private buildBloom(w: number, h: number, levels: number) {
    for (let i = 0; i < levels; i++) {
      const s = 2 ** (i + 1);
      const o = { type: THREE.HalfFloatType } as const;
      this.down.push(makeRT(Math.max(1, w / s | 0), Math.max(1, h / s | 0), { ...o, name: `bloom.d${i}` }));
      this.up.push(makeRT(Math.max(1, w / s | 0), Math.max(1, h / s | 0), { ...o, name: `bloom.u${i}` }));
    }
    for (let i = 0; i < levels; i++) {
      const src: N = i === 0 ? this.texResolved : texture(this.down[i - 1].texture);
      const srcSize = i === 0 ? U.res : vec2(src.size(int(0)));
      const down = new Pass(`bloom.down${i}`, Fn(() => {
        const q = uv(), t = vec2(1).div(srcSize).toVar();
        const S = (x: number, y: number) => {
          const c = src.sample(q.add(t.mul(vec2(x, y)))).level(0).xyz;
          if (i > 0) return vec4(c, 1);
          // Soft-limit fireflies on the first step.
          const e = c.mul(textureLoad(this.texExp, ivec2(0, 0)).x).min(900).toVar();
          const k = float(1).div(luminance(e).mul(0.25).add(1));
          return vec4(e.mul(k), k);
        };
        const s = S(-1, -1).add(S(1, -1)).add(S(-1, 1)).add(S(1, 1)).mul(0.125)
          .add(S(0, 0).mul(0.125))
          .add(S(-2, 0).add(S(2, 0)).add(S(0, -2)).add(S(0, 2)).mul(0.0625))
          .add(S(-2, -2).add(S(2, -2)).add(S(-2, 2)).add(S(2, 2)).mul(0.03125)).toVar();
        return vec4(s.xyz.div(max(s.w, 1e-4)), 1);
      })());
      let up: Pass | null = null;
      if (i < levels - 1) {
        const lower = texture(i === levels - 2 ? this.down[i + 1].texture : this.up[i + 1].texture), same = texture(this.down[i].texture);
        up = new Pass(`bloom.up${i}`, Fn(() => {
          const q = uv(), t = vec2(1).div(vec2(lower.size(int(0)))).toVar();
          const S = (x: number, y: number) => lower.sample(q.add(t.mul(vec2(x, y)))).level(0).xyz;
          const b = S(-1, -1).add(S(1, -1)).add(S(-1, 1)).add(S(1, 1)).add(S(0, -1).add(S(0, 1)).add(S(-1, 0)).add(S(1, 0)).mul(2)).add(S(0, 0).mul(4)).div(16);
          return vec4(same.sample(q).level(0).xyz.mul(0.42).add(b), 1);
        })());
      }
      this.bloomPasses.push({ down, up });
    }
  }

  private film(): N {
    const bloomTex = texture(this.up[0].texture);
    return Fn(() => {
      const q = uv().toVar();
      const meter = textureLoad(this.texExp, ivec2(0, 0)).toVar(), E = meter.x, wb = max(meter.y, 1).toVar();
      const c0 = q.sub(0.5).toVar();
      const r2 = dot(c0, c0).toVar();
      // Lateral chromatic aberration, zero in the middle, under a pixel at the corners.
      const ca = c0.mul(r2).mul(0.0042).mul(this.aberration);
      const T = (o: N) => this.texResolved.sample(q.add(o)).level(0).xyz;
      const px = U.invRes;
      const g0 = T(vec2(0)).toVar();
      const col = vec3(T(ca).x, g0.y, T(ca.negate()).z).toVar();
      // Unsharp mask limited to the local range, to undo the softness of temporal filtering.
      const n = T(vec2(0, px.y)), s = T(vec2(0, px.y.negate())), e = T(vec2(px.x, 0)), w = T(vec2(px.x.negate(), 0));
      const mn = min(g0, min(min(n, s), min(e, w))), mx = max(g0, max(max(n, s), max(e, w)));
      const blur = n.add(s).add(e).add(w).mul(0.25);
      const sharp = clamp(g0.add(g0.sub(blur).mul(this.sharpen)), mn.mul(0.92), mx.mul(1.08)).sub(g0);
      col.assign(max(col.add(sharp), 0).mul(E));
      col.assign(mix(col, bloomTex.sample(q).level(0).xyz, this.bloom));
      // Natural light falloff towards the corners.
      const v = float(1).div(float(1).add(r2.mul(0.62).mul(this.vignette)));
      col.mulAssign(v.mul(v));
      col.mulAssign(vec3(wb.reciprocal(), 1, wb).div(wb.reciprocal().mul(0.2126).add(0.7152).add(wb.mul(0.0722))));
      const o = filmCurve(grade(col)).toVar();
      // Grain follows density: strongest in the mid-tones, finer than a pixel block.
      const gp = q.mul(this.outRes).floor();
      const h = hash22(gp.add(vec2(fract(U.frame.mul(0.618)).mul(1711), fract(U.frame.mul(0.381)).mul(977)))).toVar();
      const gauss = h.x.add(h.y).sub(1);
      const lum = luminance(o);
      o.addAssign(gauss.mul(0.015).mul(this.grain).mul(sqrt(max(lum, 0.0)).mul(float(1.15).sub(lum)).add(0.03)));
      const srgb = select(o.lessThan(vec3(0.0031308)), o.mul(12.92), pow(max(o, 1e-6), vec3(1 / 2.4)).mul(1.055).sub(0.055));
      return vec4(saturate(srgb.add(h.y.sub(0.5).div(255))), 1);
    })();
  }

  setSize(w: number, h: number) {
    this.history.setSize(w, h);
    this.sharpRT.setSize(w, h);
    this.cocRT.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.bokehRT.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.down.forEach((d, i) => d.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
    this.up.forEach((d, i) => d.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
    this.reset();
  }

  /** Drops accumulated history, after a cut. */
  reset() {
    this.age.value = 0;
  }

  /** Resolves `input` into the history buffer. */
  resolve(r: Renderer) {
    this.texExp.value = this.exposure.read.texture;
    this.texHist.value = this.history.read.texture;
    this.pTaa.render(r, this.history.write);
    this.texResolved.value = this.history.write.texture;
  }

  /** Meters, blooms and writes the picture. */
  output(r: Renderer, target: RT | null, dt: number, rush = 0) {
    this.pMeter.render(r, this.meterRT);
    this.adaptRate.value = this.age.value < 3 ? 1 : Math.max(1 - Math.exp(-dt * 1.6), rush * 0.5);
    this.texExp.value = this.exposure.read.texture;
    this.pAdapt.render(r, this.exposure.write);
    this.exposure.swap();
    this.texExp.value = this.exposure.read.texture;
    if (this.lens) {
      this.texFocus.value = this.focusRT.read.texture;
      this.pFocus.render(r, this.focusRT.write);
      this.focusRT.swap();
      this.texFocus.value = this.focusRT.read.texture;
      this.pCoc.render(r, this.cocRT);
      this.pBokeh.render(r, this.bokehRT);
      this.pLens.render(r, this.sharpRT);
      this.texResolved.value = this.sharpRT.texture;
    }
    this.bloomPasses.forEach((b, i) => b.down.render(r, this.down[i]));
    for (let i = this.bloomPasses.length - 2; i >= 0; i--) this.bloomPasses[i].up!.render(r, this.up[i]);
    this.pFinal.render(r, target);
    this.history.swap();
    this.age.value++;
  }
}

/** Colour decisions made on scene-referred light: warm highlights, slightly cool deep shadows, restrained saturation. */
const grade = fn('grade', 'vec3', [['c', 'vec3']], ([c]) => {
  const l = luminance(c).toVar();
  const night = U.night;
  // Rods take over in the dark: colours drain and shift to blue.
  // Lamplight is bright and warm enough to keep its colour.
  const warm = saturate(c.x.sub(c.z).div(max(l, 1e-4)).mul(0.9));
  const rod = saturate(night.mul(float(1).sub(smoothstep(0.015, 0.3, l)))).mul(0.55).mul(warm.oneMinus());
  const x = mix(c, vec3(0.62, 0.82, 1.22).mul(l), rod).toVar();
  const sh = smoothstep(0.18, 0.0, l), hi = smoothstep(0.25, 2.2, l);
  x.mulAssign(mix(vec3(1), vec3(0.965, 0.995, 1.05), sh.mul(0.8)));
  x.mulAssign(mix(vec3(1), vec3(1.03, 1.0, 0.955), hi.mul(0.7)));
  return max(mix(vec3(luminance(x)), x, 1.04), 0);
});

/** Filmic response: AgX base (Troy Sobotka) with extra contrast, as a print would add. Returns display-linear. */
const filmCurve = fn('filmCurve', 'vec3', [['c', 'vec3']], ([c]) => {
  const inset = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  const outset = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  const x = clamp(log2(max(inset.mul(c), 1e-10)), -12.47393, 4.026069).add(12.47393).div(16.5).toVar();
  const x2 = x.mul(x).toVar(), x4 = x2.mul(x2).toVar();
  const y = x4.mul(x2).mul(15.5).sub(x4.mul(x).mul(40.14)).add(x4.mul(31.96)).sub(x2.mul(x).mul(6.868)).add(x2.mul(0.4298)).add(x.mul(0.1191)).sub(0.00232).toVar();
  // Look: a little more slope and saturation than the neutral base.
  const lum = luminance(y);
  const k = pow(max(y, 0), vec3(1.22)).toVar();
  const sat = mix(vec3(luminance(k)), k, 1.22);
  void lum;
  return pow(max(outset.mul(sat), 0), vec3(2.2));
});
