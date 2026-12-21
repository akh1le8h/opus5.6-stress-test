// The deferred resolve: turns the G-buffer into lit colour in one full-screen draw.
import * as THREE from 'three/webgpu';
import {
  clamp, Discard, dot, float, Fn, If, max, min, mix, normalize, pow, reflect, saturate, select, smoothstep, step, texture, textureLoad, uv, vec2,
  vec3, vec4, type N,
} from './tsl';
import { Pass, type RT } from './pass';
import { U } from './frame';
import { isSky, pixel, readG, viewRay } from './screen';
import { envBrdf, ggx, luminance, multiBounceAO, orenNayar, schlick, specOcclusion } from './brdf';
import { ign } from './noise';
import type { Shadows } from './shadows';
import type { Atmosphere } from '../sky/atmosphere';
import type { EnvMap } from '../sky/envmap';
import { background } from '../sky/celestial';

export interface LightingInputs {
  gbuffer: RT;
  linZ: RT;
  shadows: Shadows;
  atm: Atmosphere;
  env: EnvMap;
  /** Screen-space (bounce light rgb, visibility a). */
  gi?: (q: N, p: N) => N;
  /** Screen-space sun occlusion for detail below shadow-map size. */
  contact?: (q: N, wp: N, n: N, z: N) => N;
  /** Clouds in front of the sky: (radiance, transmittance). */
  clouds?: (q: N) => N;
  /** Sunlight let through by the clouds above a point. */
  cloudShadow?: (wp: N) => N;
  /** Large-scale (sky visibility, bent xz, -) and local ground colour bounce. */
  skyOcclusion?: (wp: N) => N;
  bounce?: (wp: N, n: N) => N;
  /** Under water: multiplies (direct light, sky light). */
  waterLight?: (wp: N, n: N) => { direct: N; sky: N };
  /** Screen-space reflections for glossy ground: (radiance, weight). */
  reflections?: (q: N, wp: N, r: N, rough: N) => N;
  /** Extra local lights. */
  local?: (s: { p: N; n: N; V: N; albedo: N; rough: N; f0: N; trans: N }) => N;
  /** Traced light in and around the hut: mean incoming light for a normal, and how far to trust it (0..1). */
  probes?: { at: (p: N, n: N, v: N) => N; inside: (p: N) => N };
}

/** Sky, sun, moon, stars and clouds, for pixels nothing covers. Separate so neither pass runs out of texture slots in WebGL2. */
export function skyPass(i: LightingInputs): Pass {
  return new Pass('sky', Fn(() => {
    const q = uv().toVar(), z = textureLoad(i.linZ.texture, pixel(q)).x;
    const out = vec4(0, 0, 0, 1).toVar();
    If(isSky(z), () => {
      const c = background(i.atm, normalize(viewRay(q)), U.tanHalfFov.mul(2).mul(U.invRes.y)).toVar();
      if (i.clouds) {
        const cl = i.clouds(q).toVar();
        c.assign(c.mul(cl.w).add(cl.xyz));
      }
      out.assign(vec4(c, 1));
    });
    return out;
  })());
}

export function lightingPass(i: LightingInputs): Pass {
  return new Pass('lighting', Fn(() => {
    const q = uv().toVar(), p = pixel(q).toVar();
    const z = textureLoad(i.linZ.texture, p).x.toVar();
    const ray = viewRay(q).toVar();
    const out = vec4(0, 0, 0, 1).toVar();

    Discard(isSky(z));
    {
      const g = readG(i.gbuffer, p);
      const wp = U.camPos.add(ray.mul(z)).toVar();
      const n = normalize(g.normal).toVar(), V = normalize(U.camPos.sub(wp)).toVar(), L = U.lightDir;
      const albedo = g.albedo.toVar(), rough = clamp(g.rough, 0.045, 1).toVar();
      // Values above 1 mark cloth: it glows in its own colour, not leaf green.
      const cloth = step(1.0, g.trans).toVar(), trans = g.trans.sub(cloth).toVar();
      const nv = clamp(dot(n, V), 0.02, 1).toVar(), nlRaw = dot(n, L).toVar();
      const leaf = step(0.02, trans).toVar();
      const rnd = ign(vec2(p), U.frame.mod(64)).toVar();

      // ---- sun or moon
      const sh = float(0).toVar();
      const facing = max(nlRaw, leaf);
      If(facing.greaterThan(0), () => {
        sh.assign(i.shadows.soft(wp, normalize(mix(n, L, leaf.mul(0.85))), rnd));
        if (i.cloudShadow) sh.mulAssign(i.cloudShadow(wp));
        if (i.contact) If(sh.greaterThan(0.01), () => { sh.mulAssign(mix(i.contact!(q, wp, n, z), float(1), leaf.mul(0.4))); });
      });
      const water = i.waterLight?.(wp, n);
      const E = U.lightColor.mul(sh).toVar();
      if (water) E.mulAssign(water.direct);
      const H = normalize(L.add(V));
      const nl = saturate(nlRaw).toVar(), nh = saturate(dot(n, H)), vh = saturate(dot(V, H));
      const F0 = vec3(g.f0);
      const F = schlick(F0, vh).toVar();
      const diff = albedo.mul(orenNayar(nl, nv, dot(L, V), rough.mul(0.9).mul(leaf.oneMinus()))).mul(F.oneMinus());
      const spec = F.mul(ggx(nh, nv, nl, max(rough.mul(rough), 0.0025))).min(60);
      const direct = diff.add(spec).mul(nl).toVar();
      // Light that enters a leaf on the far side leaves it yellow-green, and mostly straight on.
      const through = mix(pow(max(albedo, 1e-4), vec3(0.62, 0.6, 0.86)).mul(vec3(0.62, 0.72, 0.42)), albedo.mul(albedo).mul(vec3(1.0, 0.94, 0.86)), cloth).toVar();
      const ahead = pow(saturate(dot(V, L).negate()), 5);
      direct.addAssign(through.mul(trans).mul(saturate(nlRaw.negate().mul(0.82).add(0.18)).mul(0.24).add(ahead.mul(0.34))));
      const col = direct.mul(E).toVar();

      // ---- sky and surroundings
      const gi = i.gi ? i.gi(q, p).toVar() : vec4(0, 0, 0, 1);
      const occ = i.skyOcclusion ? i.skyOcclusion(wp).toVar() : vec4(1, 0, 0, 0);
      // Leaves and blades carry their own baked occlusion; the screen-space term would count it twice.
      const ao = g.ao.mul(mix(gi.w, float(1), leaf.mul(0.62))).toVar();
      const bent = normalize(n.add(vec3(occ.y, 0, occ.z).mul(occ.x.oneMinus()).mul(1.2)));
      const skyE = i.env.diffuse(bent).mul(occ.x).toVar();
      // Horizontal surfaces see sky; walls and undersides see lit ground.
      const up = n.y.mul(0.5).add(0.5);
      const bounce = i.bounce ? i.bounce(wp, n).mul(up.oneMinus()) : i.env.diffuse(vec3(0, 1, 0)).mul(0.15).mul(up.oneMinus());
      const amb = skyE.mul(mix(up, float(1), 0.35)).add(bounce).toVar();
      const back = i.env.diffuse(n.negate()).mul(occ.x);
      if (water) { amb.mulAssign(water.sky); }
      const hut = i.probes ? i.probes.inside(wp).toVar() : float(0), dim = float(1).toVar(), backL = back.toVar();
      if (i.probes) {
        If(hut.greaterThan(0), () => {
          const e = i.probes!.at(wp, n, V).toVar();
          amb.assign(mix(amb, e, hut));
          backL.assign(mix(back, i.probes!.at(wp, n.negate(), V), hut.mul(leaf)));
          // Reflections of a sky that is mostly hidden by walls.
          dim.assign(mix(float(1), saturate(luminance(i.probes!.at(wp, reflect(V.negate(), n), V)).div(max(luminance(i.env.diffuse(reflect(V.negate(), n))), 1e-5)).mul(1.15)), hut));
        });
      }
      col.addAssign(albedo.mul(amb).mul(multiBounceAO(ao, albedo)));
      col.addAssign(through.mul(trans).mul(backL).mul(ao).mul(0.55));
      col.addAssign(albedo.mul(gi.xyz).mul(mix(float(1), float(0.4), hut)));

      // ---- reflections
      const R = reflect(V.negate(), n).toVar();
      const ab = envBrdf(rough, nv);
      const so = specOcclusion(nv, ao.mul(mix(float(1), occ.x, 0.7)), rough).mul(smoothstep(-0.35, 0.15, R.y).mul(0.75).add(0.25));
      const refl = i.env.specular(R, rough).mul(so).mul(dim).toVar();
      if (i.reflections) {
        const s = i.reflections(q, wp, R, rough).toVar();
        refl.assign(mix(refl, s.xyz, s.w));
      }
      if (water) refl.mulAssign(water.sky.x.mul(0.2));
      col.addAssign(refl.mul(F0.mul(ab.x).add(ab.y)).mul(mix(float(1), float(0.45), leaf)));

      if (i.local) col.addAssign(i.local({ p: wp, n, V, albedo, rough, f0: g.f0, trans }));
      out.assign(vec4(min(col, 3000), 1));
    }
    return out;
  })());
}
void THREE; void texture; void select; void vec2;
