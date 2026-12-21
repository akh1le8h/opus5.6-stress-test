// One material for everything people made: it reads the kind of surface from the vertices.
import * as THREE from 'three/webgpu';
import { abs, attribute, float, Fn, fract, If, max, min, mix, normalize, pow, saturate, select, sin, smoothstep, step, varyingProperty, vec2, vec3, vec4, type N } from '../gfx/tsl';
import { shadowMaterial, surfaceMaterial, type Surface } from '../gfx/gbuffer';
import { luminance } from '../gfx/brdf';
import { noiseTex } from '../gfx/noisetex';
import type { Shadows } from '../gfx/shadows';
import { bumpUv } from '../world/tree';
import { Surfaces } from '../world/surfaces';
import { K, type Kit } from './kit';

export interface PropIn { p: N; n: N; uv: N; col: N; mat: N }

export function propSurface(s: Surfaces, i: PropIn): Surface {
  const kind = i.mat.x.add(0.5).floor().toVar(), seed = i.mat.y.toVar(), edge = i.mat.z.toVar(), grime = i.mat.w.toVar();
  const is = (...k: number[]) => k.map((v) => kind.equal(v)).reduce((a: N, b: N) => a.or(b));
  const uv = i.uv.toVar(), g = Surfaces.gradients(uv), m = noiseTex(uv.mul(0.55).add(seed)).toVar(), m2 = noiseTex(uv.mul(2.3).add(seed.mul(3))).toVar();
  const alb = i.col.toVar(), rough = float(0.8).toVar(), f0 = float(0.038).toVar(), ao = float(1).toVar(), slope = vec2(0).toVar(), trans = float(0).toVar();

  If(is(K.wood, K.lime, K.oiled, K.paint, K.shingle), () => {
    const t = s.sample('plank', uv, g, 0.85);
    const h = t.h.toVar(), wood = t.albedo.mul(seed.mul(0.5).add(0.72)).toVar(), l = luminance(t.albedo);
    slope.assign(t.slope); ao.assign(t.ao); rough.assign(t.rough);
    // Corners get rubbed pale; dirt settles low and in the grain.
    const rub = smoothstep(0.55, 1.0, edge.add(m2.x.sub(0.5).mul(0.5))).toVar();
    If(is(K.wood), () => {
      alb.mulAssign(wood);
      alb.mulAssign(mix(vec3(1), vec3(0.6, 0.57, 0.5), grime.mul(m.x.mul(1.2).add(0.2)).clamp(0, 1)));
      alb.mulAssign(rub.mul(0.18).add(1));
      alb.assign(mix(alb, vec3(0.1, 0.115, 0.055), smoothstep(0.62, 0.8, m.y.add(grime.mul(0.12))).mul(0.35)));
    });
    If(is(K.oiled), () => {
      // Handled for decades: darker, warmer, smoother.
      alb.mulAssign(mix(vec3(0.115, 0.062, 0.031), vec3(0.3, 0.185, 0.1), smoothstep(0.1, 0.42, l)).mul(seed.mul(0.35).add(0.85)));
      alb.mulAssign(rub.mul(0.3).add(1));
      alb.mulAssign(mix(float(1), m.x.mul(0.8).add(0.45), grime.mul(0.6)));
      rough.assign(mix(float(0.42), float(0.66), m2.x)); slope.mulAssign(0.65);
    });
    If(is(K.lime, K.paint), () => {
      // Paint wears off edges and raised grain, and flakes in patches.
      const lim = is(K.lime);
      const worn = saturate(smoothstep(0.56, 0.74, m.y.mul(0.6).add(m2.y.mul(0.45)).add(edge.mul(select(lim, float(0.03), float(0.12)))).add(grime.mul(0.1)).sub(select(lim, float(0.07), float(0.02)))).add(rub.mul(select(lim, float(0.1), float(0.6)))).mul(smoothstep(0.3, 0.62, h).mul(0.5).add(0.5))).toVar();
      const coat = alb.mul(m.x.mul(0.22).add(0.87)).mul(smoothstep(0.05, 0.4, h).mul(0.22).add(0.78)).mul(mix(vec3(1), vec3(0.86, 0.79, 0.66), smoothstep(0.45, 0.75, m2.y).mul(0.4)));
      alb.assign(mix(coat, wood.mul(vec3(0.92, 0.82, 0.7)), worn.mul(0.85)));
      rough.assign(mix(select(lim, float(0.9), float(0.55)), t.rough, worn));
      slope.mulAssign(mix(float(0.55), float(1), worn));
    });
    If(is(K.shingle), () => {
      alb.mulAssign(wood.mul(vec3(0.86, 0.88, 0.92))).mulAssign(smoothstep(0, 0.09, abs(fract(uv.y.mul(1)).sub(0.5))).mul(0.1).add(0.95));
      const moss = smoothstep(0.52, 0.66, m.y.mul(0.7).add(grime.mul(0.24)).add(m2.x.mul(0.12)).sub(0.04)).mul(0.7);
      alb.assign(mix(alb, mix(vec3(0.05, 0.062, 0.018), vec3(0.24, 0.25, 0.19), step(0.6, m2.z)), moss));
      slope.mulAssign(1.25);
    });
  });

  If(is(K.clay, K.stone, K.terracotta), () => {
    const t = s.sample('stone', uv, g, select(is(K.stone), float(0.6), float(0.34)));
    slope.assign(t.slope.mul(select(is(K.stone), float(1), float(0.45)))); ao.assign(t.ao); rough.assign(t.rough);
    If(is(K.stone), () => { alb.mulAssign(t.albedo.mul(0.92)); alb.assign(mix(alb, vec3(0.06, 0.07, 0.025), smoothstep(0.55, 0.75, m.y).mul(0.4))); });
    If(is(K.clay), () => {
      alb.mulAssign(mix(vec3(0.27, 0.165, 0.098), vec3(0.42, 0.285, 0.18), m.x)).mulAssign(t.h.mul(0.5).add(0.72));
      // Soot where the smoke has licked it.
      alb.assign(mix(alb, vec3(0.018, 0.016, 0.015), saturate(grime.mul(1.35).sub(m2.x.mul(0.5)))));
    });
    If(is(K.terracotta), () => { alb.mulAssign(mix(vec3(0.33, 0.145, 0.075), vec3(0.47, 0.235, 0.135), m.x)).mulAssign(m2.x.mul(0.4).add(0.78)); alb.assign(mix(alb, vec3(0.5, 0.45, 0.38), smoothstep(0.62, 0.8, m2.y).mul(0.35))); rough.assign(0.82); });
  });
  If(is(K.iron), () => {
    const rust = smoothstep(0.5, 0.72, m.y.add(m2.x.mul(0.3)).sub(0.12)).toVar();
    alb.assign(mix(vec3(0.05, 0.048, 0.047), vec3(0.17, 0.07, 0.03), rust.mul(0.8)).mul(m2.x.mul(0.5).add(0.75)));
    rough.assign(mix(float(0.42), float(0.85), rust)); f0.assign(mix(float(0.3), float(0.05), rust)); slope.assign(m2.xy.sub(0.5).mul(0.25));
  });
  If(is(K.brass), () => { alb.assign(vec3(0.42, 0.27, 0.085).mul(m2.x.mul(0.5).add(0.7))); rough.assign(m.x.mul(0.3).add(0.2)); f0.assign(0.42); });
  If(is(K.glaze), () => {
    const lip = smoothstep(0.75, 0.9, edge);
    alb.mulAssign(m2.x.mul(0.16).add(0.92)).mulAssign(smoothstep(0.08, 0.16, m2.w).mul(0.25).add(0.75));
    alb.assign(mix(alb, vec3(0.3, 0.19, 0.11), lip));
    rough.assign(mix(m.x.mul(0.12).add(0.13), float(0.7), lip)); f0.assign(0.05);
  });
  If(is(K.glass), () => { alb.mulAssign(0.16); rough.assign(m.x.mul(0.12).add(0.06)); f0.assign(0.075); trans.assign(0.3); });
  If(is(K.cloth), () => {
    // Warp and weft, plus the slubs of hand-spun thread.
    const w = uv.mul(430), th = sin(w.x.mul(3.14159)).mul(sin(w.y.mul(3.14159)));
    alb.mulAssign(m2.x.mul(0.3).add(0.82)).mulAssign(th.mul(0.09).add(0.95)).mulAssign(noiseTex(vec2(uv.x.mul(0.3), uv.y.mul(19)).add(seed)).x.mul(0.22).add(0.88));
    slope.assign(vec2(sin(w.x.mul(6.28318)), sin(w.y.mul(6.28318))).mul(0.12)); rough.assign(0.96); f0.assign(0.03); trans.assign(1.12);
  });
  If(is(K.rope), () => {
    const lay = fract(uv.y.mul(34).add(uv.x.mul(38))).sub(0.5).abs().mul(2).toVar();
    alb.mulAssign(lay.mul(0.45).add(0.6)).mulAssign(m2.x.mul(0.5).add(0.72)); slope.assign(vec2(lay.sub(0.5).mul(0.9), lay.sub(0.5).mul(0.5))); rough.assign(0.95); ao.assign(lay.mul(0.4).add(0.6));
  });
  If(is(K.wicker), () => {
    const c = uv.mul(vec2(46, 62)).toVar(), row = c.y.floor(), odd = row.mod(2);
    const over = sin(c.x.add(odd).mul(3.14159)).toVar(), strand = float(1).sub(pow(abs(c.y.fract().sub(0.5)).mul(2), 2)).toVar();
    alb.mulAssign(strand.mul(0.6).add(0.32)).mulAssign(over.mul(0.2).add(0.82)).mulAssign(noiseTex(vec2(row.mul(0.137), uv.x.mul(1.5)).add(seed)).x.mul(0.6).add(0.68));
    slope.assign(vec2(over.mul(0.4), c.y.fract().sub(0.5).mul(-1.5))); ao.assign(strand.mul(0.55).add(0.45)); rough.assign(0.72);
  });
  If(is(K.plain), () => { alb.mulAssign(m2.x.mul(0.3).add(0.83)); rough.assign(0.75); });

  const n = bumpUv(i.n, i.p, uv, slope);
  return { albedo: max(alb, 0.004), normal: n, rough: min(rough, 1), ao, f0, trans };
}

/** Rough mean albedo per kind, for tracing bounced light. */
const MEAN: Record<number, [number, number, number]> = {
  [K.wood]: [0.25, 0.225, 0.19], [K.lime]: [0.72, 0.72, 0.72], [K.oiled]: [0.19, 0.115, 0.06], [K.clay]: [0.32, 0.21, 0.13], [K.iron]: [0.06, 0.05, 0.045], [K.glaze]: [0.8, 0.8, 0.8],
  [K.cloth]: [0.8, 0.8, 0.8], [K.rope]: [0.7, 0.7, 0.7], [K.stone]: [0.3, 0.26, 0.2], [K.glass]: [0.14, 0.14, 0.14], [K.paint]: [0.85, 0.85, 0.85], [K.terracotta]: [0.38, 0.18, 0.1],
  [K.plain]: [0.9, 0.9, 0.9], [K.brass]: [0.4, 0.26, 0.09], [K.wicker]: [0.65, 0.65, 0.65], [K.shingle]: [0.2, 0.19, 0.175],
};
export const meanAlbedo = (k: Kit) => (v: number): [number, number, number] => { const m = MEAN[k.mat[v * 4]]; return [m[0] * k.col[v * 3], m[1] * k.col[v * 3 + 1], m[2] * k.col[v * 3 + 2]]; };

/** Mesh of a kit, static in the world. */
export function propMesh(name: string, kit: Kit, s: Surfaces, scene: THREE.Scene, shadows: Shadows | null, cascades = [0, 1, 2, 3],
  o: { /** casts shadows from the table lamp */ lamp?: boolean; /** moves points (w = 1) and directions (w = 0) */ ride?: (p: N, w: 0 | 1) => N; /** the same, one frame ago */ rode?: (p: N) => N; /** wetness 0..1 at a world position */ wet?: (p: N) => N } = {}): THREE.Mesh {
  const g = kit.geometry();
  const v = (k: string, t: string) => varyingProperty(t, `${name}_${k}`);
  const vP = v('p', 'vec3'), vN = v('n', 'vec3'), vU = v('u', 'vec2'), vC = v('c', 'vec3'), vM = v('m', 'vec4');
  const mesh = new THREE.Mesh(g, surfaceMaterial({
    name, vertex: () => {
      const l = attribute('position', 'vec3'), p = o.ride ? o.ride(l, 1).toVar() : l, n = attribute('normal', 'vec3');
      vP.assign(p); vN.assign(o.ride ? o.ride(n, 0) : n); vU.assign(attribute('uv', 'vec2')); vC.assign(attribute('col', 'vec3')); vM.assign(attribute('mat', 'vec4'));
      return { position: p, prev: o.rode ? o.rode(l) : p };
    },
    surface: () => {
      const f = propSurface(s, { p: vP, n: normalize(vN), uv: vU, col: vC, mat: vM });
      if (!o.wet) return f;
      // Below the splash line: algae, then barnacle crust, and dark wet wood.
      const w = o.wet(vP).toVar(), y = vP.y.add(noiseTex(vP.xz.add(vP.y).mul(1.3)).x.sub(0.5).mul(0.22)).toVar();
      const green = smoothstep(0.24, 0.02, y).mul(0.8), crust = smoothstep(0.02, 0.1, y).mul(smoothstep(0.32, 0.2, y)).mul(smoothstep(0.5, 0.62, noiseTex(vec2(vU.x.mul(7), vU.y.mul(7))).y));
      const alb = mix(mix(f.albedo, vec3(0.045, 0.055, 0.018), green), vec3(0.42, 0.4, 0.35), crust.mul(0.6));
      return { ...f, albedo: alb.mul(mix(float(1), float(0.5), w)), rough: mix(f.rough, float(0.25), w.mul(0.8)) };
    },
  }));
  mesh.frustumCulled = false;
  scene.add(mesh);
  if (shadows) {
    const sm = new THREE.Mesh(g, shadowMaterial(name, Fn(() => shadows.clip.mul(vec4(o.ride ? o.ride(attribute('position', 'vec3'), 1) : attribute('position', 'vec3'), 1)))(), THREE.FrontSide));
    sm.frustumCulled = false;
    sm.userData.cascades = cascades;
    sm.userData.lamp = o.lamp;
    shadows.scene.add(sm);
  }
  return mesh;
}
