// Helpers for reading the G-buffer and turning pixels back into world positions.
import { float, ivec2, max, textureLoad, uv, vec2, type N } from './tsl';
import { U } from './frame';
import type { RT } from './pass';

export const pixel = (q: N = uv()): N => ivec2(q.mul(U.res));

/** Unnormalised view ray whose component along the camera axis is 1. */
export const viewRay = (q: N): N => U.rayBase.add(U.rayX.mul(q.x)).add(U.rayY.mul(q.y));

export const worldFrom = (q: N, linZ: N): N => U.camPos.add(viewRay(q).mul(linZ));

/** World position -> (uv, view depth). */
export const project = (m: N, p: N): { uv: N; w: N } => {
  const c = m.mul(p).toVar();
  const w = max(c.w, 1e-4);
  return { uv: vec2(c.x.div(w).mul(0.5).add(0.5), c.y.div(w).mul(-0.5).add(0.5)), w: c.w };
};

export interface GSample { albedo: N; ao: N; normal: N; rough: N; motion: N; trans: N; f0: N }

export function readG(g: RT, p: N): GSample {
  const a = textureLoad(g.textures[0], p).toVar(), b = textureLoad(g.textures[1], p).toVar(), c = textureLoad(g.textures[2], p).toVar();
  return { albedo: a.xyz.mul(a.xyz), ao: a.w, normal: b.xyz, rough: b.w, motion: c.xy, trans: c.z, f0: c.w };
}

/** Distances at or beyond this are sky. */
export const SKY_Z = 60000;
export const isSky = (z: N): N => z.greaterThan(float(SKY_Z * 0.5));
