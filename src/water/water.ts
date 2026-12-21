// The water surface: refracts and reflects the lit scene, carries foam, and thins out to nothing on the sand.
import * as THREE from 'three/webgpu';
import {
  abs, clamp, Discard, dot, exp, float, floor, Fn, ivec2, length, log2, max, min, mix, normalize, pow, reflect, refract, saturate, select,
  smoothstep, sqrt, texture, textureLoad, varying, vec2, vec3, vec4, type N,
} from '../gfx/tsl';
import type { RT } from '../gfx/pass';
import { U } from '../gfx/frame';
import { project, viewRay } from '../gfx/screen';
import { ggx } from '../gfx/brdf';
import { ign } from '../gfx/noise';
import { noiseTex } from '../gfx/noisetex';
import { traceReflection } from '../gfx/ssr';
import type { Shadows } from '../gfx/shadows';
import type { EnvMap } from '../sky/envmap';
import { Clipmap } from '../world/clipmap';
import type { Surf } from './surf';
import { PATCH, type WindSea } from './fft';
import { BODY, type Caustics, EXTINCT } from './caustics';
import { foamTex } from './foam';

const EARTH = 6371000;

export interface WaterInputs {
  /** 1 where something floating keeps the sea out. */
  dry?: (xz: N) => N;
  lit: RT; linZ: RT; shadows: Shadows; env: EnvMap; surf: Surf; sea: WindSea; caustics: Caustics;
}

export class Water {
  readonly scene = new THREE.Scene();
  readonly clip: Clipmap;

  constructor(private readonly i: WaterInputs, opt: { grid: number; levels: number; cell: number; ssr: number }) {
    this.scene.matrixWorldAutoUpdate = false;
    this.clip = new Clipmap(opt.grid, opt.levels, opt.cell);
    const { sea, surf } = i;
    const xz = this.clip.xz, cell = this.clip.cell;
    const lod = (b: number): N => max(log2(cell.div(PATCH[b] / 256)), 0);
    const inside = surf.inside(xz);
    const v = surf.view.sample(surf.mapUv(xz)).level(0);
    const d0 = sea.disp(0, xz, lod(0)), d1 = sea.disp(1, xz, lod(1));
    const swell = surf.swell(xz, (surf as unknown as { clock: N }).clock).x.mul(smoothstep(900, 200, length(xz)));
    const open = d0.add(d1).add(vec3(0, swell, 0));
    const near = vec3(0, v.x, 0).add(d1.mul(smoothstep(0.12, 1.0, v.w)).mul(0.55));
    const dsp = mix(open, near, inside);
    const p0 = vec3(xz.x, 0, xz.y).add(dsp);
    const far = p0.xz.sub(U.camPos.xz);
    // The horizon is where the planet curves away.
    const pos = vec3(p0.x, p0.y.sub(dot(far, far).div(2 * EARTH)), p0.z).toVar();

    const m = new THREE.NodeMaterial();
    m.name = 'water';
    m.fog = false; m.lights = false;
    m.side = THREE.DoubleSide;
    m.transparent = true;
    m.depthWrite = true;
    // Colour is premultiplied; destination alpha falls to 0 where there is water, which marks it for the temporal filter.
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
    m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    m.vertexNode = U.viewProj.mul(vec4(pos, 1));
    m.fragmentNode = this.shade(varying(pos), varying(xz), opt.ssr);
    for (const mesh of this.clip.meshes(m)) this.scene.add(mesh);
  }

  private shade(wp: N, xz: N, ssrSteps: number): N {
    const { lit, linZ, shadows, env, surf, sea } = this.i;
    return Fn(() => {
      const c = U.viewProj.mul(vec4(wp, 1)).toVar();
      const q = vec2(c.x.div(c.w).mul(0.5).add(0.5), c.y.div(c.w).mul(-0.5).add(0.5)).toVar();
      const z = c.w.toVar();
      const behind = textureLoad(linZ.texture, ivec2(q.mul(U.res))).x.toVar();
      const ray = viewRay(q).toVar(), rl = length(ray).toVar(), V = ray.div(rl).negate().toVar();
      const ground = U.camPos.add(ray.mul(behind)).toVar();
      const inside = surf.inside(xz).toVar();
      const s = surf.view.sample(surf.mapUv(xz)).level(0).toVar();
      const drop = wp.y.sub(ground.y).toVar(); // water standing over the visible ground
      const depth = mix(max(drop, 0), min(max(drop, 0), s.w.add(0.05)), inside).toVar();
      if (this.i.dry) Discard(this.i.dry(xz).greaterThan(0.5));
      Discard(inside.greaterThan(0.5).and(s.w.lessThan(0.0008)).and(drop.lessThan(0.004)));

      // ---- slopes: simulated waves plus wind ripples, calmer where the water is thin
      const d = mix(float(6), s.w, inside).toVar();
      const g0 = sea.slope(0, xz).toVar(), g1 = sea.slope(1, xz).toVar(), g2 = sea.slope(2, xz).toVar();
      const a0 = inside.oneMinus().toVar(), a1 = smoothstep(0.1, 1.1, d).mul(mix(float(1), float(0.6), inside)).toVar(), a2 = smoothstep(0.006, 0.2, d).mul(mix(float(1), float(0.72), inside)).toVar();
      // Cat's paws: the breeze touches the water unevenly.
      const gust = smoothstep(0.3, 0.72, noiseTex(xz.div(47).add(U.windDir.mul(U.time).mul(-0.012))).x).mul(0.85).add(0.4).toVar();
      a2.mulAssign(gust);
      const slope = s.yz.mul(inside).add(g0.xy.mul(a0)).add(g1.xy.mul(a1)).add(g2.xy.mul(a2)).toVar();
      const lost = max(g0.w.sub(dot(g0.xy, g0.xy)), 0).mul(a0).add(max(g1.w.sub(dot(g1.xy, g1.xy)), 0).mul(a1.mul(a1))).add(max(g2.w.sub(dot(g2.xy, g2.xy)), 0).mul(a2.mul(a2)));
      const alpha = sqrt(lost.mul(1.1).add(0.00016)).clamp(0.012, 0.42).toVar();

      // ---- foam
      const fm = surf.foam.sample(surf.mapUv(xz)).level(0).toVar();
      const fuv = xz.sub(fm.zw).toVar();
      const t1 = foamTex(fuv.div(1.55)).toVar(), t2 = foamTex(fuv.yx.div(3.7).add(0.31)).toVar();
      const keep = t1.x.mul(0.62).add(t2.x.mul(0.45)).toVar();
      const shoreFoam = smoothstep(0.55, 0.05, drop).mul(noiseTex(xz.div(9).add(U.time.mul(0.01))).x).mul(1.1).mul(inside.oneMinus());
      const amount = max(fm.x.mul(inside), shoreFoam).toVar();
      const cover = keep.sub(float(1.0).sub(amount)).toVar();
      const foam = smoothstep(0.0, 0.2, cover).mul(smoothstep(0.03, 0.2, amount)).toVar();
      const thick = smoothstep(0.05, 0.5, cover).toVar();
      foam.mulAssign(thick.mul(0.35).add(0.63));
      slope.addAssign(vec2(t1.y.sub(0.4), t2.y.sub(0.4)).mul(foam).mul(0.8));

      const n = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar();
      const nv = max(dot(n, V), 0.015).toVar();

      // ---- light at the surface
      const L = U.lightDir, rnd = ign(floor(q.mul(U.res)), U.frame.mod(64)).toVar();
      const sh = shadows.soft(wp, vec3(0, 1, 0), rnd).toVar();
      const E = U.lightColor.mul(sh).toVar();
      const sky = env.diffuse(vec3(0, 1, 0)).toVar();

      // ---- what lies below, seen through the bent ray
      const T = refract(V.negate(), n, float(1 / 1.333)).toVar();
      const run = depth.div(max(T.y.negate(), 0.25)).min(4).toVar();
      const pr = project(U.viewProj, vec4(wp.add(T.mul(run.min(2.5))), 1));
      // Fade the bend out where it would look past the edge of the picture.
      const shift = pr.uv.sub(q).toVar(), room = min(q, q.oneMinus());
      const q2 = clamp(q.add(shift.mul(smoothstep(vec2(0), abs(shift).mul(1.8).add(1e-4), room))), 0.001, 0.999).toVar();
      const z2 = textureLoad(linZ.texture, ivec2(q2.mul(U.res))).x.toVar();
      const ok = z2.greaterThan(z.sub(0.02));
      const qb = select(ok, q2, q).toVar(), zb = select(ok, z2, behind).toVar();
      const floorP = U.camPos.add(viewRay(qb).mul(zb));
      // Never longer than the bent ray could have travelled in water this deep.
      const path = mix(min(length(floorP.sub(wp)), 60), min(length(floorP.sub(wp)), run.mul(1.25).add(0.05)), inside).toVar();
      const below = textureLoad(lit.texture, ivec2(qb.mul(U.res))).xyz.mul(0.0).add(texture(lit.texture, qb).level(0).xyz).toVar();
      const ext = vec3(...EXTINCT);
      const through = exp(ext.mul(path).negate()).toVar();
      const murk = vec3(...BODY).mul(through.mul(through).oneMinus()).toVar();
      const cosS = dot(V.negate(), L).toVar();
      const forward = pow(saturate(cosS), 5).mul(2.4).add(0.8);
      const body = murk.mul(E.mul(saturate(L.y.add(0.1))).mul(forward).mul(1 / Math.PI).add(sky));
      const under = below.mul(through).add(body).toVar();

      // ---- what it mirrors
      const R = reflect(V.negate(), n).toVar();
      R.y.assign(abs(R.y).add(0.004));
      R.assign(normalize(R));
      const lodR = clamp(log2(alpha.mul(70).add(0.6)), 0, 6);
      const mirror = env.mirror(R, lodR).toVar();
      const ss = traceReflection(linZ, (h: N) => texture(lit.texture, h).level(0).xyz.min(200), wp.add(n.mul(0.01)), R, rnd, { steps: ssrSteps, reach: 70 }).toVar();
      mirror.assign(mix(mirror, ss.xyz, ss.w));
      // Mean Fresnel reflectance of a rough sea (Bruneton).
      const F = float(0.02).add(float(0.98).mul(pow(nv.oneMinus(), exp(alpha.mul(-2.69)).mul(5)).div(float(1).add(pow(alpha, 1.5).mul(22.7))))).toVar();
      const H = normalize(L.add(V)), nl = saturate(dot(n, L)), Fs = float(0.02).add(float(0.98).mul(pow(saturate(float(1).sub(dot(V, H))), 5)));
      const glint = ggx(saturate(dot(n, H)), nv, max(nl, 0.02), max(alpha.mul(alpha).mul(2), 0.00045)).mul(nl).mul(Fs).min(900);

      const col = mix(under, mirror, F).add(E.mul(glint)).toVar();

      // ---- foam sits on top: bright, matt, a little translucent at its edges
      const froth = vec3(0.8, 0.82, 0.82).mul(t1.z.mul(0.3).add(0.72)).mul(t1.y.mul(0.35).add(0.78));
      const wrap = saturate(dot(n, L).mul(0.7).add(0.3));
      const lit2 = froth.mul(E.mul(wrap).mul(1 / Math.PI).add(sky.mul(1.02))).add(mirror.mul(0.02));
      col.assign(mix(col, lit2, foam));

      // The film ends in a rounded lip a few millimetres thick.
      const a = smoothstep(0.0, 0.0065, drop).toVar();
      const edge = max(a, smoothstep(30, 60, z));
      return vec4(col.min(3000).mul(edge), edge);
    })();
  }

  update(cam: THREE.Vector3) { this.clip.update(cam); }
}
