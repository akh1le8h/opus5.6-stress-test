// Physically based sky after Hillaire 2020: transmittance, multiple scattering and sky-view LUTs.
// Distances in kilometres. Radiance is per unit of solar illuminance times E_SUN.
import * as THREE from 'three/webgpu';
import {
  abs, acos, atan, clamp, cos, dot, exp, float, floor, fn, Fn, int, length, Loop, max, normalize, pow, saturate,
  select, sin, smoothstep, sqrt, texture, uniform, uv, vec2, vec3, vec4, type N,
} from '../gfx/tsl';
import { makeRT, Pass, type Renderer } from '../gfx/pass';
import { U } from '../gfx/frame';

export const RG = 6360, RT_ = 6460;
/** Solar illuminance above the atmosphere, in scene units. */
export const E_SUN = 14;
/** Moonlight is far brighter than in reality so it survives half-float buffers; exposure does the rest. */
export const E_MOON = 14 / 420;
const RAY = [5.802e-3, 13.558e-3, 33.1e-3];
const OZO = [0.65e-3, 1.881e-3, 0.085e-3];
const MIE_S = 3.996e-3, MIE_A = 0.444e-3;
const SUN_TINT = [1.0, 0.972, 0.93];
const PI = Math.PI;

/** Aerosol load: 1 is a clear continental day, sea air is hazier. */
export const haze = uniform(1.55) as N;

const density = (h: N) => vec3(exp(h.div(-8)), exp(h.div(-1.2)), max(float(0), float(1).sub(abs(h.sub(25)).div(15))));

const medium = (h: N) => {
  const d = density(h).toVar();
  const ray = vec3(...RAY).mul(d.x);
  const mie = float(MIE_S).mul(d.y).mul(haze);
  const ext = ray.add(float(MIE_S + MIE_A).mul(d.y).mul(haze)).add(vec3(...OZO).mul(d.z));
  return { ray, mie, ext };
};

/** Distance along a ray to a sphere around the planet centre, or -1. */
const raySphere = fn('raySphere', 'float', [['r', 'float'], ['mu', 'float'], ['R', 'float']], ([r, mu, R]) => {
  const b = r.mul(mu), c = r.mul(r).sub(R.mul(R));
  const disc = b.mul(b).sub(c).toVar();
  const s = sqrt(max(disc, 0)).toVar();
  const t0 = b.negate().sub(s).toVar(), t1 = b.negate().add(s).toVar();
  return select(disc.lessThan(0), float(-1), select(t0.greaterThan(0), t0, select(t1.greaterThan(0), t1, float(-1))));
});

export const phaseR = (c: N) => float(3 / (16 * PI)).mul(c.mul(c).add(1));
const hg = (c: N, g: number) => float((1 - g * g) / (4 * PI)).div(pow(float(1 + g * g).sub(c.mul(2 * g)), 1.5));
/** Forward haze lobe plus a tight aureole around the disc. */
export const phaseM = (c: N) => hg(c, 0.76).mul(0.86).add(hg(c, 0.965).mul(0.14));

export class Atmosphere {
  readonly transmittance = makeRT(256, 64, { name: 'sky.transmittance' });
  private readonly multi = makeRT(32, 32, { name: 'sky.multi' });
  /** 0: everything but the sun's Mie lobe. 1: sun Mie in-scatter without its phase. */
  readonly view = makeRT(256, 192, { count: 2, name: 'sky.view' });
  private readonly pTrans: Pass;
  private readonly pMulti: Pass;
  private readonly pView: Pass;
  private lutHaze = -1;

  constructor() {
    this.view.textures.forEach((t) => { t.wrapS = THREE.RepeatWrapping; });

    // ---- transmittance to the top of the atmosphere
    this.pTrans = new Pass('sky.transmittance', Fn(() => {
      const q = uv();
      const H = float(Math.sqrt(RT_ * RT_ - RG * RG));
      const rho = H.mul(q.y).toVar();
      const r = sqrt(rho.mul(rho).add(RG * RG)).toVar();
      const dmin = float(RT_).sub(r), dmax = rho.add(H);
      const d = dmin.add(q.x.mul(dmax.sub(dmin))).toVar();
      const mu = select(d.lessThan(1e-4), float(1), H.mul(H).sub(rho.mul(rho)).sub(d.mul(d)).div(r.mul(d).mul(2))).clamp(-1, 1).toVar();
      const tau = vec3(0).toVar();
      const N_ = 48;
      Loop(N_, ({ i }: N) => {
        const t = float(i).add(0.5).div(N_).mul(d);
        const h = sqrt(r.mul(r).add(t.mul(t)).add(r.mul(mu).mul(t).mul(2))).sub(RG);
        tau.addAssign(medium(h).ext.mul(d.div(N_)));
      });
      return vec4(exp(tau.negate()), 1);
    })());

    // ---- isotropic multiple scattering
    this.pMulti = new Pass('sky.multi', Fn(() => {
      const q = uv();
      const muS = q.x.mul(2).sub(1).toVar();
      const r = float(RG).add(q.y.clamp(0.002, 0.998).mul(RT_ - RG)).toVar();
      const sunD = vec3(sqrt(max(float(1).sub(muS.mul(muS)), 0)), muS, 0).toVar();
      const L2 = vec3(0).toVar(), f = vec3(0).toVar();
      const S = 8;
      Loop(S * S, ({ i }: N) => {
        const a = float(int(i).mod(int(S))).add(0.5).div(S), b = floor(float(i).div(S)).add(0.5).div(S);
        const th = a.mul(2 * PI), cp = float(1).sub(b.mul(2)), sp = sqrt(max(float(1).sub(cp.mul(cp)), 0));
        const dir = vec3(cos(th).mul(sp), cp, sin(th).mul(sp)).toVar();
        const tG = raySphere(r, dir.y, float(RG)).toVar(), tT = raySphere(r, dir.y, float(RT_)).toVar();
        const tm = select(tG.greaterThan(0), tG, tT).toVar();
        const T = vec3(1).toVar(), l = vec3(0).toVar(), lf = vec3(0).toVar();
        const M = 18, dt = tm.div(M).toVar();
        Loop({ start: int(0), end: int(M), type: 'int', condition: '<', name: 'k' }, ({ k }: N) => {
          const t = float(k).add(0.35).mul(dt);
          const p = vec3(0, r, 0).add(dir.mul(t)).toVar();
          const pr = length(p).toVar(), up = p.div(pr);
          const m = medium(pr.sub(RG));
          const ext = m.ext.toVar(), sca = m.ray.add(m.mie).toVar();
          const Ts = exp(ext.mul(dt).negate()).toVar();
          const mS = dot(up, sunD).toVar();
          const S1 = sca.mul(this.sunT(pr, mS)).mul(1 / (4 * PI));
          l.addAssign(T.mul(S1.sub(S1.mul(Ts)).div(ext)));
          lf.addAssign(T.mul(sca.sub(sca.mul(Ts)).div(ext)));
          T.mulAssign(Ts);
        });
        const gp = vec3(0, r, 0).add(dir.mul(tG)).toVar();
        const gn = normalize(gp), gs = dot(gn, sunD);
        l.addAssign(select(tG.greaterThan(0), T.mul(this.sunT(float(RG), gs)).mul(saturate(gs)).mul(0.12 / PI), vec3(0)));
        L2.addAssign(l.div(S * S));
        f.addAssign(lf.div(S * S));
      });
      return vec4(L2.div(vec3(1).sub(f)), 1);
    })());

    // ---- sky around the camera
    this.pView = new Pass('sky.view', this.buildView());
  }

  /** Transmittance towards space, zero where the planet is in the way. */
  sunT(r: N, mu: N): N {
    const H = Math.sqrt(RT_ * RT_ - RG * RG);
    const rho = sqrt(max(r.mul(r).sub(RG * RG), 0));
    const d = max(float(0), r.negate().mul(mu).add(sqrt(max(r.mul(r).mul(mu.mul(mu).sub(1)).add(RT_ * RT_), 0))));
    const dmin = float(RT_).sub(r), dmax = rho.add(H);
    const T = texture(this.transmittance.texture, vec2(d.sub(dmin).div(dmax.sub(dmin)), rho.div(H))).level(0).xyz;
    const muH = sqrt(max(float(1).sub(float(RG * RG).div(r.mul(r))), 0)).negate();
    return T.mul(smoothstep(muH.sub(0.0055), muH.add(0.0055), mu));
  }

  private buildView(): N[] {
    const q = uv();
    const r = float(RG).add(max(U.camPos.y, 2).mul(0.001));
    const az = q.x.sub(0.5).mul(2 * PI);
    const beta = acos(sqrt(r.mul(r).sub(RG * RG)).div(r));
    const zh = float(PI).sub(beta);
    const c1 = float(1).sub(q.y.mul(2)), c2 = q.y.mul(2).sub(1);
    const za = select(q.y.lessThan(0.5), zh.mul(float(1).sub(c1.mul(c1))), zh.add(beta.mul(c2.mul(c2))));
    const dir = vec3(cos(az).mul(sin(za)), cos(za), sin(az).mul(sin(za)));
    const march = (mieOnly: boolean) => Fn(() => {
      const d = dir.toVar(), rr = r.toVar();
      const tG = raySphere(rr, d.y, float(RG)).toVar(), tT = raySphere(rr, d.y, float(RT_)).toVar();
      const tm = select(tG.greaterThan(0), tG, tT).toVar();
      const sun = U.sunDir, moon = U.moonDir;
      const pRs = phaseR(dot(d, sun)).toVar(), pRm = phaseR(dot(d, moon)).toVar(), pMm = phaseM(dot(d, moon)).toVar();
      const T = vec3(1).toVar(), A = vec3(0).toVar(), prev = float(0).toVar();
      const M = 36;
      Loop(M, ({ i }: N) => {
        const s = float(i).add(1).div(M), t1 = s.mul(s).mul(tm).toVar(), dt = t1.sub(prev).toVar(), t = prev.add(dt.mul(0.4));
        const p = vec3(0, rr, 0).add(d.mul(t)).toVar();
        prev.assign(t1);
        const pr = length(p).toVar(), up = p.div(pr).toVar();
        const m = medium(pr.sub(RG));
        const ext = m.ext.toVar(), ray = m.ray.toVar(), mie = m.mie.toVar();
        const Ts = exp(ext.mul(dt).negate()).toVar();
        const W = T.mul(vec3(1).sub(Ts)).div(ext).toVar();
        const mS = dot(up, sun).toVar(), mM = dot(up, moon).toVar();
        const sT = this.sunT(pr, mS).mul(vec3(...SUN_TINT)).toVar();
        if (mieOnly) A.addAssign(W.mul(sT).mul(mie));
        else {
          const mT = this.sunT(pr, mM).mul(E_MOON / E_SUN).toVar();
          const ms = this.ms(pr, mS).add(this.ms(pr, mM).mul(E_MOON / E_SUN));
          A.addAssign(W.mul(ray.mul(sT.mul(pRs).add(mT.mul(pRm))).add(mT.mul(mie).mul(pMm)).add(ray.add(mie).mul(ms))));
        }
        T.mulAssign(Ts);
      });
      return vec4(A.mul(E_SUN), 1);
    })();
    return [march(false), march(true)];
  }

  private ms(r: N, mu: N): N {
    return texture(this.multi.texture, vec2(mu.mul(0.5).add(0.5), r.sub(RG).div(RT_ - RG))).level(0).xyz;
  }

  /** LUT coordinates of a world direction. */
  private viewUv(dir: N): N {
    const r = float(RG).add(max(U.camPos.y, 2).mul(0.001));
    const beta = acos(sqrt(r.mul(r).sub(RG * RG)).div(r));
    const zh = float(PI).sub(beta).toVar();
    const za = acos(clamp(dir.y, -1, 1)).toVar();
    const v1 = float(0.5).sub(sqrt(max(float(1).sub(za.div(zh)), 0)).mul(0.5));
    const v2 = sqrt(max(za.sub(zh).div(beta), 0)).mul(0.5).add(0.5);
    const v = select(za.lessThan(zh), clamp(v1, 0.0027, 0.4974), clamp(v2, 0.5026, 0.9973));
    return vec2(atan(dir.z, dir.x).div(2 * PI).add(0.5), v);
  }

  /** Sky radiance without the discs of sun, moon and stars. */
  sky(dir: N): N {
    const p = this.viewUv(dir).toVar();
    const a = texture(this.view.textures[0], p).level(0).xyz, b = texture(this.view.textures[1], p).level(0).xyz;
    return a.add(b.mul(phaseM(dot(dir, U.sunDir))));
  }

  /** Same without the sharp solar aureole, for ambient light and fog. */
  skySoft(dir: N): N {
    const p = this.viewUv(dir).toVar();
    const a = texture(this.view.textures[0], p).level(0).xyz, b = texture(this.view.textures[1], p).level(0).xyz;
    return a.add(b.mul(hg(dot(dir, U.sunDir), 0.6)));
  }

  /** Extinction from the camera to space along a view direction. */
  extinction(dir: N): N {
    return this.sunT(float(RG).add(max(U.camPos.y, 2).mul(0.001)), dir.y);
  }

  update(r: Renderer) {
    if (this.lutHaze !== haze.value) {
      this.lutHaze = haze.value;
      this.pTrans.render(r, this.transmittance);
      this.pMulti.render(r, this.multi);
    }
    this.pView.render(r, this.view);
  }
}

/** CPU copy of the transmittance integral, for the light colour uniforms. */
export function transmittanceCPU(sinAlt: number, heightKm = 0.01, hz = haze.value as number): [number, number, number] {
  const r = RG + heightKm, mu = sinAlt;
  const muH = -Math.sqrt(1 - (RG / r) ** 2);
  const vis = THREE.MathUtils.smoothstep(mu, muH - 0.0055, muH + 0.0055);
  if (vis <= 0) return [0, 0, 0];
  const m = Math.max(mu, muH + 1e-4);
  const d = -r * m + Math.sqrt(r * r * (m * m - 1) + RT_ * RT_);
  const tau = [0, 0, 0], n = 40;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const t1 = d * ((i + 1) / n) ** 2, dt = t1 - prev, t = prev + dt * 0.5;
    prev = t1;
    const h = Math.sqrt(r * r + t * t + 2 * r * m * t) - RG;
    const dr = Math.exp(-h / 8), dm = Math.exp(-h / 1.2) * hz, dz = Math.max(0, 1 - Math.abs(h - 25) / 15);
    for (let c = 0; c < 3; c++) tau[c] += (RAY[c] * dr + (MIE_S + MIE_A) * dm + OZO[c] * dz) * dt;
  }
  return [0, 1, 2].map((c) => Math.exp(-tau[c]) * vis * SUN_TINT[c]) as [number, number, number];
}
