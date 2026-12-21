// Fur, beards and hair: the skin plus a stack of shells, each cut down to the strands that reach that high.
import * as THREE from 'three/webgpu';
import { abs, attribute, float, floor, Fn, fract, instanceIndex, max, mix, normalize, select, step, varyingProperty, vec2, vec3, vec4, type N } from '../gfx/tsl';
import { shadowMaterial, surfaceMaterial } from '../gfx/gbuffer';
import { hash22 } from '../gfx/noise';
import { noiseTex } from '../gfx/noisetex';
import type { Shadows } from '../gfx/shadows';
import type { MeshData } from '../world/mesher';

export interface FurData extends MeshData { /** albedo and strand length */ col: Float32Array; /** direction the hair lies */ comb: Float32Array }

export interface FurOptions {
  /** World position of the vertex, `hair` metres off the skin in the model's own frame, now or one frame ago. */
  place: (hair: N, old: boolean) => N;
  /** Model direction to world. */
  turn: (v: N) => N;
  /** Spacing of strands, metres, and how far they lean along the comb. */
  spacing: number; lean?: number;
  shells: number;
  extra?: Record<string, [Float32Array, number]>;
  cascades?: number[];
}

export function furMesh(name: string, d: FurData, o: FurOptions, scene: THREE.Scene, shadows: Shadows): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  const a = (k: string, v: Float32Array, n: number) => g.setAttribute(k, new THREE.BufferAttribute(v as Float32Array<ArrayBuffer>, n));
  a('position', d.pos, 3); a('normal', d.nor, 3); a('ao', d.ao, 1); a('col', d.col, 4); a('comb', d.comb, 3);
  for (const [k, [v, n]] of Object.entries(o.extra ?? {})) a(k, v, n);
  g.setIndex(new THREE.BufferAttribute(d.idx, 1));
  g.instanceCount = o.shells;
  const v = (k: string, t: string) => varyingProperty(t, `${name}_${k}`);
  const vL = v('l', 'vec3'), vN = v('n', 'vec3'), vM = v('m', 'vec3'), vC = v('c', 'vec4'), vH = v('h', 'vec2');
  const run = (full: boolean) => {
    const n = attribute('normal', 'vec3'), col = attribute('col', 'vec4'), comb = attribute('comb', 'vec3'), h = float(instanceIndex).div(o.shells - 1).toVar();
    // Strands leave the skin upright and bend over towards their tips.
    const hair = normalize(n.add(comb.mul(h.mul(o.lean ?? 1.5).add(0.25)))).mul(h.mul(col.w)).toVar(), w = o.place(hair, false).toVar();
    vL.assign(attribute('position', 'vec3')); vN.assign(n); vH.assign(vec2(h, attribute('ao', 'float'))); vC.assign(col);
    if (full) vM.assign(o.turn(normalize(n.add(comb.mul(0.35)))));
    return { position: w, prev: full ? o.place(hair, true) : w };
  };
  // One strand stands in every cell of a fine grid laid over the skin from its dominant side.
  const strands = Fn(() => {
    const m = abs(vN).toVar(), q = select(m.y.greaterThan(max(m.x, m.z)), vL.xz, select(m.x.greaterThan(m.z), vL.zy, vL.xy)).div(o.spacing).toVar();
    const cell = floor(q), r = hash22(cell.add(300)).toVar(), dd = fract(q).sub(0.5).sub(r.sub(0.5).mul(0.55)).length();
    const len = r.y.mul(0.55).add(0.45).mul(noiseTex(vL.xz.mul(9).add(vL.y.mul(5))).x.mul(0.6).add(0.72));
    return max(step(vH.x, 0.001), step(vH.x, len).mul(step(dd, mix(float(0.62), float(0.16), vH.x.div(len).clamp(0, 1)))));
  })();
  const mesh = new THREE.Mesh(g, surfaceMaterial({
    name, vertex: () => run(true), alpha: strands,
    surface: () => {
      const n = noiseTex(vL.xz.mul(14).add(vL.y.mul(9))).x, tone = n.mul(0.35).add(0.83), bare = step(vC.w, 0.0012), h = vH.x;
      return { albedo: vC.xyz.mul(tone).mul(mix(h.mul(0.62).add(0.55), float(1), bare)), normal: normalize(vM), rough: mix(float(0.62), float(0.4), bare), ao: vH.y.mul(mix(h.mul(0.75).add(0.25), float(1), bare)), trans: mix(h.mul(0.5).add(1.05), float(0), bare), f0: float(0.045) };
    },
  }));
  const sg = g.clone() as THREE.InstancedBufferGeometry;
  sg.instanceCount = 1;
  const sm = new THREE.Mesh(sg, shadowMaterial(name, Fn(() => shadows.clip.mul(vec4(run(false).position, 1)))(), THREE.FrontSide));
  for (const q of [mesh, sm]) q.frustumCulled = false;
  sm.userData.cascades = o.cascades ?? [0, 1]; sm.userData.lamp = true;
  scene.add(mesh); shadows.scene.add(sm);
  return mesh;
}
void vec3;
