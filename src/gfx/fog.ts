// Sea haze: marched through the shadow map near the camera so light forms shafts, analytic further out.
import {
  abs, clamp, dot, exp, float, Fn, If, int, ivec2, length, Loop, max, min, mix, normalize, pow, saturate, select, smoothstep, texture, textureLoad, uniform, uv,
  vec2, vec3, vec4, type N,
} from './tsl';
import { makeRT, Pass, type Renderer, type RT } from './pass';
import { U } from './frame';
import { isSky, viewRay } from './screen';
import { ign } from './noise';
import { noiseLod } from './noisetex';
import type { Shadows } from './shadows';
import type { Atmosphere } from '../sky/atmosphere';

export class Haze {
  private readonly rt = makeRT(2, 2, { name: 'haze' });
  private readonly march: Pass;
  private readonly comp: Pass;
  /** Extinction per metre at sea level. */
  readonly density = uniform(0.0012) as N;
  private readonly half = uniform(vec2Js(1, 1)) as N;

  /** `extra` adds local air: dust in the hut, with the light already glowing in it. */
  constructor(shadows: Shadows, atm: Atmosphere, linZ2: RT, steps: number, extra?: (p: N) => { density: N; ambient: N; indoor: N }) {
    const NEAR = 42;
    this.march = new Pass('haze', Fn(() => {
      const q = uv().toVar(), ray = viewRay(q).toVar(), rl = length(ray).toVar(), d = ray.div(rl).toVar();
      const z = textureLoad(linZ2.texture, ivec2(q.mul(U.res))).x.toVar();
      const end = min(z.mul(rl), NEAR).toVar();
      const rnd = ign(q.mul(this.half), U.frame.mod(64));
      const cs = dot(d, U.lightDir).toVar();
      const hg = (g: number): N => float((1 - g * g) / (4 * Math.PI)).div(pow(float(1 + g * g).sub(cs.mul(2 * g)), 1.5));
      const ph = hg(0.72).mul(0.65).add(hg(0.2).mul(0.35)).toVar();
      const sky = atm.skySoft(vec3(0, 1, 0)).mul(0.5).add(atm.skySoft(normalize(vec3(d.x, 0.12, d.z))).mul(0.5)).toVar();
      const T = float(1).toVar(), S = vec3(0).toVar(), prev = float(0).toVar();
      Loop({ start: int(0), end: int(steps), type: 'int', condition: '<', name: 'hz' }, ({ hz }: N) => {
        const k = float(hz).add(rnd).div(steps), t = pow(k, 1.5).mul(end).toVar(), dt = t.sub(prev).max(0).toVar();
        prev.assign(t);
        const p = U.camPos.add(d.mul(t)).toVar();
        const puff = noiseLod(p.xz.div(19).sub(U.windDir.mul(U.time.mul(0.02))).add(p.y.div(23)), float(1)).x;
        const den = this.density.mul(exp(max(p.y, 0).div(-9))).mul(puff.mul(1.3).add(0.35)).toVar();
        const amb = sky.mul(0.8).toVar();
        if (extra) { const e = extra(p); amb.assign(mix(amb, e.ambient, e.indoor)); den.assign(mix(den, e.density, e.indoor)); }
        const light = U.lightColor.mul(shadows.hard(p, rnd)).mul(ph).add(amb).toVar();
        const a = exp(den.mul(dt).negate()).toVar();
        S.addAssign(light.mul(T).mul(a.oneMinus()));
        T.mulAssign(a);
      });
      return vec4(S, T);
    })());

    this.comp = new Pass('haze.apply', Fn(() => {
      const q = uv().toVar(), z = textureLoad(linZ2.texture, ivec2(q.mul(U.res))).x.toVar();
      // Depth-aware upsampling of the half-resolution march.
      const g = q.mul(this.half).sub(0.5).toVar(), i = g.floor().toVar(), f = g.fract().toVar(), sum = vec4(0).toVar(), ws = float(1e-4).toVar();
      for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const s = clamp(i.add(vec2(x, y)), vec2(0), this.half.sub(1)).toVar();
        const sz = textureLoad(linZ2.texture, ivec2(s.add(0.5).div(this.half).mul(U.res))).x;
        const w = (x ? f.x : f.x.oneMinus()).mul(y ? f.y : f.y.oneMinus()).mul(float(1).div(abs(min(sz, 200).sub(min(z, 200))).div(min(z, 200).mul(0.04).add(0.02)).add(0.05))).toVar();
        sum.addAssign(textureLoad(this.rt.texture, ivec2(s)).mul(w)); ws.addAssign(w);
      }
      const h = sum.div(ws).toVar();
      // Beyond the march: plain aerial perspective towards the colour of the sky at the horizon.
      const ray = viewRay(q).toVar(), rl = length(ray), d = ray.div(rl).toVar(), far = z.mul(rl).sub(NEAR).max(0).toVar();
      If(isSky(z).not(), () => {
        const mid = U.camPos.y.add(d.y.mul(far.mul(0.5)));
        const a = exp(far.mul(this.density.mul(0.55)).mul(exp(max(mid, 0).div(-60))).negate()).toVar();
        const c = atm.skySoft(normalize(vec3(d.x, 0.035, d.z)));
        h.assign(vec4(h.xyz.add(c.mul(h.w).mul(a.oneMinus())), h.w.mul(a)));
      });
      return h;
    })(), (m) => {
      m.transparent = true;
      m.blending = 5; // CustomBlending
      m.blendSrc = 201; m.blendDst = 204; // One, SrcAlpha
      m.blendSrcAlpha = 200; m.blendDstAlpha = 201; // keep the water flag in destination alpha
    });
  }

  setSize(w: number, h: number) {
    const a = Math.ceil(w / 2), b = Math.ceil(h / 2);
    this.rt.setSize(a, b);
    this.half.value.set(a, b);
  }

  render(r: Renderer, target: RT) {
    this.march.render(r, this.rt);
    this.comp.render(r, target);
  }
}
import { Vector2 } from 'three/webgpu';
function vec2Js(x: number, y: number) { return new Vector2(x, y); }
void mix; void saturate; void select; void smoothstep; void texture;
