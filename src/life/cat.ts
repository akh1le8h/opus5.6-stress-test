// The cat's coat: skin plus a stack of shells, each cut down to the hairs that reach that high.
import * as THREE from 'three/webgpu';
import { abs, attribute, float, floor, Fn, fract, instanceIndex, max, mix, normalize, pow, select, sin, smoothstep, step, varyingProperty, vec2, vec3, vec4, type N } from '../gfx/tsl';
import { U } from '../gfx/frame';
import { shadowMaterial, surfaceMaterial } from '../gfx/gbuffer';
import { hash22 } from '../gfx/noise';
import { noiseTex } from '../gfx/noisetex';
import type { Shadows } from '../gfx/shadows';
import type { CatData } from './catgen';

export function catMesh(d: CatData, at: THREE.Vector3, yaw: number, scene: THREE.Scene, shadows: Shadows, shells: number) {
  const g = new THREE.InstancedBufferGeometry();
  const a = (k: string, v: Float32Array, n: number) => g.setAttribute(k, new THREE.BufferAttribute(v as Float32Array<ArrayBuffer>, n));
  a('position', d.pos, 3); a('normal', d.nor, 3); a('ao', d.ao, 1); a('col', d.col, 4); a('comb', d.comb, 3); a('rig', d.rig, 4);
  g.setIndex(new THREE.BufferAttribute(d.idx, 1));
  g.instanceCount = shells;
  const c = Math.cos(yaw), s = Math.sin(yaw), turn = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
  const v = (k: string, t: string) => varyingProperty(t, `cat_${k}`);
  const vP = v('p', 'vec3'), vL = v('l', 'vec3'), vN = v('n', 'vec3'), vM = v('m', 'vec3'), vC = v('c', 'vec4'), vH = v('h', 'vec2');
  const place = (full: boolean) => {
    const p = attribute('position', 'vec3'), n = attribute('normal', 'vec3'), col = attribute('col', 'vec4'), comb = attribute('comb', 'vec3'), rig = attribute('rig', 'vec4');
    const h = float(instanceIndex).div(shells - 1).toVar();
    const pose = (t: N): N => {
      // Slow sleeping breath, an ear that flicks now and then, a dreaming tail.
      const breath = sin(t.mul(1.55)).mul(0.5).add(sin(t.mul(3.1).sub(0.6)).mul(0.12)).mul(rig.x).mul(0.0036);
      const jolt = (rate: number, o: number): N => pow(max(sin(t.mul(rate).add(o)), 0), 40).mul(sin(t.mul(34)));
      const off = n.mul(breath).add(vec3(0.6, 0, 0.8).mul(jolt(0.37, 0).mul(rig.y).add(jolt(0.29, 2).mul(rig.z)).mul(0.0042)));
      const curl = sin(t.mul(0.8)).mul(0.5).add(jolt(0.23, 4).mul(0.6)).mul(rig.w).mul(rig.w).mul(0.011);
      const hair = n.add(comb.mul(h.mul(1.5).add(0.25))).normalize().mul(h.mul(col.w));
      return turn(p.add(off).add(vec3(0, curl.abs(), 0)).add(normalize(vec3(p.x, 0, p.z)).mul(curl)).add(hair)).add(vec3(at.x, at.y, at.z));
    };
    const w = pose(U.time).toVar();
    vL.assign(p); vN.assign(n);
    vH.assign(vec2(h, attribute('ao', 'float'))); vC.assign(col);
    if (full) { vP.assign(w); vM.assign(turn(normalize(n.add(comb.mul(0.35))))); }
    return { position: w, prev: full ? pose(U.prevTime) : w };
  };
  // A hair stands in every cell of a fine grid laid over the skin from its dominant side.
  const hairs = Fn(() => {
    const m = abs(vN).toVar(), q = select(m.y.greaterThan(max(m.x, m.z)), vL.xz, select(m.x.greaterThan(m.z), vL.zy, vL.xy)).div(0.00105).toVar();
    const cell = floor(q), r = hash22(cell.add(300)).toVar(), dd = fract(q).sub(0.5).sub(r.sub(0.5).mul(0.55)).length();
    const len = r.y.mul(0.55).add(0.45).mul(noiseTex(vL.xz.mul(9).add(vL.y.mul(5))).x.mul(0.6).add(0.72));
    return max(step(vH.x, 0.001), step(vH.x, len).mul(step(dd, mix(float(0.62), float(0.16), vH.x.div(len).clamp(0, 1)))));
  })();
  const mesh = new THREE.Mesh(g, surfaceMaterial({
    name: 'cat', vertex: () => place(true), alpha: hairs,
    surface: () => {
      const n = noiseTex(vL.xz.mul(14).add(vL.y.mul(9))).x, tone = n.mul(0.35).add(0.83);
      const bare = step(vC.w, 0.0012), h = vH.x;
      return { albedo: vC.xyz.mul(tone).mul(mix(h.mul(0.62).add(0.55), float(1), bare)), normal: normalize(vM), rough: mix(float(0.62), float(0.4), bare), ao: vH.y.mul(mix(h.mul(0.75).add(0.25), float(1), bare)), trans: mix(h.mul(0.5).add(1.05), float(0), bare), f0: float(0.045) };
    },
  }));
  const sg = g.clone() as THREE.InstancedBufferGeometry;
  sg.instanceCount = 1;
  const sm = new THREE.Mesh(sg, shadowMaterial('cat', Fn(() => shadows.clip.mul(vec4(place(false).position, 1)))(), THREE.FrontSide));
  for (const o of [mesh, sm]) o.frustumCulled = false;
  sm.userData.cascades = [0, 1]; sm.userData.lamp = true;
  scene.add(mesh); shadows.scene.add(sm);
}
void smoothstep;
