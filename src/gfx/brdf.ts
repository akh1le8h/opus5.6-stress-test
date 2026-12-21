// Shading functions shared by the deferred resolve and the forward water pass.
import { dot, exp2, float, fn, max, min, mix, pow, saturate, select, sqrt, vec2, vec3, vec4, type N } from './tsl';

const PI = Math.PI;

/** GGX lobe with height-correlated Smith visibility, without Fresnel. `a` is roughness squared. */
export const ggx = fn('ggx', 'float', [['nh', 'float'], ['nv', 'float'], ['nl', 'float'], ['a', 'float']], ([nh, nv, nl, a]) => {
  const a2 = a.mul(a);
  const d = nh.mul(nh).mul(a2.sub(1)).add(1);
  const D = a2.div(max(d.mul(d).mul(PI), 1e-7));
  const gv = nl.mul(sqrt(nv.mul(nv).mul(a2.oneMinus()).add(a2)));
  const gl = nv.mul(sqrt(nl.mul(nl).mul(a2.oneMinus()).add(a2)));
  return D.mul(float(0.5).div(max(gv.add(gl), 1e-5)));
});

export const schlick = (f0: N, vh: N): N => f0.add(f0.oneMinus().mul(pow(saturate(float(1).sub(vh)), 5)));

/** Oren-Nayar diffuse (Fujii's form), over albedo. Rough ground stays bright away from the sun, as real soil and sand do. */
export const orenNayar = fn('orenNayar', 'float', [['nl', 'float'], ['nv', 'float'], ['lv', 'float'], ['sigma', 'float']], ([nl, nv, lv, sigma]) => {
  const s = lv.sub(nl.mul(nv));
  const t = select(s.greaterThan(0), max(max(nl, nv), 1e-3), float(1));
  const A = float(1).div(sigma.mul(0.5 - 2 / (3 * PI)).add(1));
  return A.add(sigma.mul(A).mul(s).div(t)).mul(1 / PI);
});

/** Split-sum environment BRDF, (scale, bias) for F0. */
export const envBrdf = fn('envBrdf', 'vec2', [['rough', 'float'], ['nv', 'float']], ([rough, nv]) => {
  const r = rough.mul(vec4(-1, -0.0275, -0.572, 0.022)).add(vec4(1, 0.0425, 1.04, -0.04));
  const a = min(r.x.mul(r.x), exp2(nv.mul(-9.28))).mul(r.x).add(r.y);
  return vec2(-1.04, 1.04).mul(a).add(r.zw);
});

/** Coloured multi-bounce occlusion (Jimenez): bright surfaces fill in their own creases. */
export const multiBounceAO = (ao: N, albedo: N): N => {
  const a = albedo.mul(2.0404).sub(0.3324), b = albedo.mul(-4.7951).add(0.6417), c = albedo.mul(2.7552).add(0.6903);
  return max(vec3(ao), ao.mul(a).add(b).mul(ao).add(c).mul(ao));
};

export const specOcclusion = (nv: N, ao: N, rough: N): N =>
  saturate(pow(nv.add(ao), exp2(rough.mul(-16).sub(1))).sub(1).add(ao));

export const luminance = (c: N): N => dot(c, vec3(0.2126, 0.7152, 0.0722));
void mix;
