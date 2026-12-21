// Draws trees grown by treegen: bark tubes plus individually instanced leaves, swaying together.
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cos, cross, dFdx, dFdy, dot, float, Fn, frontFacing, inversesqrt, max, mix, normalize, pow, select, sin, smoothstep, step, varyingProperty,
  vec2, vec3, vec4, type N,
} from '../gfx/tsl';
import { U } from '../gfx/frame';
import { shadowMaterial, surfaceMaterial, type Surface } from '../gfx/gbuffer';
import { noiseTex } from '../gfx/noisetex';
import { gustAt, swayAt } from '../gfx/wind';
import type { Shadows } from '../gfx/shadows';
import type { LayerName } from './materials';
import { Surfaces } from './surfaces';
import type { BarkData, LeafData, TreeData } from './treegen';

/** Turns a tangent-space slope into a world normal using screen derivatives, for meshes without tangents. */
export function bumpUv(n: N, p: N, uv: N, slope: N): N {
  const p1 = dFdx(p), p2 = dFdy(p), u1 = dFdx(uv), u2 = dFdy(uv);
  const a = cross(p2, n), b = cross(n, p1);
  const t = a.mul(u1.x).add(b.mul(u2.x)).toVar(), s = a.mul(u1.y).add(b.mul(u2.y)).toVar();
  const k = inversesqrt(max(max(dot(t, t), dot(s, s)), 1e-12));
  return normalize(n.add(t.mul(k).mul(slope.x)).add(s.mul(k).mul(slope.y)));
}

/** Sideways displacement of wood and leaves: nothing at the trunk, a hand's breadth at the twigs. */
const branchSway = (xz: N, bend: N, t: N, reach: number): N => {
  const w = swayAt(xz, t, xz.x.mul(0.9).add(xz.y.mul(0.6)), 1.15).mul(pow(bend, 1.35)).mul(reach).toVar();
  return vec3(w.x, dot(w, w).mul(-1.4), w.y);
};

export const quatRotate = (q: N, v: N): N => {
  const t = cross(q.xyz, v).mul(2);
  return v.add(t.mul(q.w)).add(cross(q.xyz, t));
};

const LEAF_ROWS: [number, number][] = [[0.27, 0.84], [0.56, 1], [0.82, 0.64]];

function leafGeometry(simple: boolean): THREE.InstancedBufferGeometry {
  // x: -1..1 across, y: 0..1 along, z: half width at that row.
  const g = new THREE.InstancedBufferGeometry();
  if (simple) {
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, -1, 0.5, 1, 1, 0.5, 1, 0, 1, 0]), 3));
    g.setIndex([0, 2, 1, 1, 2, 3]);
    return g;
  }
  const v = [0, 0, 0], idx: number[] = [];
  for (const [t, w] of LEAF_ROWS) v.push(-1, t, w, 0, t, w, 1, t, w);
  v.push(0, 1, 0);
  idx.push(0, 2, 1, 0, 3, 2);
  for (let r = 0; r < 2; r++) { const a = 1 + r * 3; idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4); }
  idx.push(7, 8, 10, 8, 9, 10);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
  g.setIndex(idx);
  return g;
}

export interface LeafLook { top: [number, number, number]; young: [number, number, number]; under: [number, number, number]; old: [number, number, number]; gloss: number }

const COAST_LEAF: LeafLook = { top: [0.026, 0.047, 0.012], young: [0.075, 0.112, 0.024], under: [0.118, 0.135, 0.085], old: [0.27, 0.13, 0.024], gloss: 0.36 };

export class Leaves {
  constructor(d: LeafData, origin: N, scene: THREE.Scene, shadows: Shadows | null, reach: number, look: LeafLook = COAST_LEAF, cascades = [0, 1, 2]) {
    const inst = (g: THREE.InstancedBufferGeometry) => {
      g.setAttribute('la', new THREE.InstancedBufferAttribute(d.a, 4));
      g.setAttribute('lq', new THREE.InstancedBufferAttribute(d.q, 4));
      g.setAttribute('lb', new THREE.InstancedBufferAttribute(d.b, 4));
      g.instanceCount = d.count;
      return g;
    };
    const vN = varyingProperty('vec3', 'lN'), vX = varyingProperty('vec3', 'lX'), vS = varyingProperty('vec4', 'lS'), vT = varyingProperty('vec2', 'lT');
    const place = (full: boolean) => {
      const p = attribute('position', 'vec3'), a = attribute('la', 'vec4'), q = attribute('lq', 'vec4'), b = attribute('lb', 'vec4');
      const l = a.w, t = p.y, s = p.x;
      const half = p.z.mul(l).mul(0.225);
      const at = (time: N) => {
        const g = gustAt(a.xz.add(origin.xz), time);
        const f = sin(time.mul(b.z.mul(4).add(6.5)).add(b.z.mul(40))).mul(g).toVar(), f2 = cos(time.mul(b.y.mul(3).add(5)).add(b.y.mul(31))).mul(g);
        // Cupped across, arched along; the breeze rocks each blade about its stalk.
        const z = abs(s).mul(half).mul(0.34).sub(t.mul(t).mul(l).mul(0.17)).add(f.mul(t).mul(l).mul(0.2)).add(s.mul(half).mul(f2).mul(0.55));
        const local = vec3(s.mul(half), t.mul(l), z);
        return origin.add(a.xyz).add(quatRotate(q, local)).add(branchSway(a.xz, b.w, time, reach));
      };
      if (full) {
        vN.assign(quatRotate(q, normalize(vec3(s.mul(-0.32), t.mul(0.3), 1))));
        vX.assign(quatRotate(q, vec3(1, 0, 0)));
        vS.assign(vec4(b.xyz, l));
        vT.assign(vec2(s, t));
      }
      return { position: at(U.time), prev: full ? at(U.prevTime) : vec3(0) };
    };
    const mesh = new THREE.Mesh(inst(leafGeometry(false)), surfaceMaterial({
      name: 'leaves', side: THREE.DoubleSide, vertex: () => place(true),
      surface: (): Surface => {
        const s = vT.x, t = vT.y, tint = vS.y, r = vS.z;
        const top = mix(vec3(...look.top), vec3(...look.young), pow(tint, 2.2).mul(0.85)).toVar();
        top.assign(mix(top, vec3(...look.old), step(0.962, r).mul(smoothstep(0.2, 0.9, t).mul(0.5).add(0.5))));
        // Pale midrib and faint side veins; blemishes near the edges.
        const rib = smoothstep(0.1, 0.03, abs(s));
        const vein = smoothstep(0.35, 0.0, abs(t.mul(9).add(abs(s).mul(-1.6)).fract().sub(0.5))).mul(0.16);
        top.assign(mix(top, vec3(0.13, 0.155, 0.06), rib.mul(0.55)));
        top.mulAssign(float(1).add(vein));
        const under = mix(vec3(...look.under), top.mul(1.6), 0.25).mul(float(1).sub(rib.mul(-0.25)));
        const front = select(frontFacing, float(1), float(0)).toVar();
        const n = normalize(vN).mul(front.mul(2).sub(1));
        return {
          albedo: mix(under, top, front), normal: normalize(n.add(vX.mul(s.mul(0.12)))),
          rough: mix(float(0.78), float(look.gloss).add(tint.mul(0.16)), front), ao: pow(vS.x, 1.15), trans: float(0.72), f0: mix(float(0.03), float(0.046), front),
        };
      },
    }));
    mesh.frustumCulled = false;
    scene.add(mesh);
    if (shadows) {
      const sm = new THREE.Mesh(inst(leafGeometry(true)), shadowMaterial('leaves', Fn(() => shadows.clip.mul(vec4(place(false).position, 1)))()));
      sm.frustumCulled = false;
      sm.userData.cascades = cascades;
      shadows.scene.add(sm);
    }
  }
}

export class Bark {
  readonly mesh: THREE.Mesh;
  constructor(d: BarkData, origin: N, layer: LayerName, surf: Surfaces, scene: THREE.Scene, shadows: Shadows | null, reach: number, cascades = [0, 1, 2, 3]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(d.nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
    g.setAttribute('aux', new THREE.BufferAttribute(d.aux, 3));
    g.setIndex(new THREE.BufferAttribute(d.idx, 1));
    const vP = varyingProperty('vec3', 'bP'), vN = varyingProperty('vec3', 'bN'), vU = varyingProperty('vec2', 'bU'), vA = varyingProperty('vec3', 'bA');
    const place = (full: boolean) => {
      const p = attribute('position', 'vec3'), a = attribute('aux', 'vec3');
      const at = (t: N) => origin.add(p).add(branchSway(p.xz, a.y, t, reach));
      const now = at(U.time).toVar();
      if (full) { vP.assign(origin.add(p)); vN.assign(attribute('normal', 'vec3')); vU.assign(attribute('uv', 'vec2')); vA.assign(a); }
      return { position: now, prev: full ? at(U.prevTime) : now };
    };
    this.mesh = new THREE.Mesh(g, surfaceMaterial({ name: 'bark', vertex: () => place(true), surface: () => barkSurface(surf, layer, vP, vN, vU, vA) }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    if (shadows) {
      const sm = new THREE.Mesh(g, shadowMaterial('bark', Fn(() => shadows.clip.mul(vec4(place(false).position, 1)))(), THREE.FrontSide));
      sm.frustumCulled = false;
      sm.userData.cascades = cascades;
      shadows.scene.add(sm);
    }
  }
}

function barkSurface(surf: Surfaces, layer: LayerName, p: N, nIn: N, uv: N, aux: N): Surface {
  const n = normalize(nIn).toVar(), q = uv.mul(1.4).toVar();
  const s = surf.sample(layer, q, Surfaces.gradients(q));
  const thick = smoothstep(0.012, 0.09, aux.z).toVar();
  const m = noiseTex(p.xz.add(p.y.mul(0.6)).div(1.1)).toVar();
  // Twigs are smooth and reddish; limbs grey and furrowed.
  const alb = mix(vec3(0.105, 0.075, 0.052), s.albedo.mul(m.x.mul(0.6).add(0.75)).mul(vec3(1.12, 1.05, 0.98)), thick).toVar();
  // Salt-side lichen, and moss in the damp crook of every fork.
  const lichen = smoothstep(0.55, 0.68, m.y.add(m.w.sub(0.5).mul(0.2))).mul(thick).mul(0.55);
  alb.assign(mix(alb, vec3(0.285, 0.3, 0.235).mul(s.h.add(0.45)), lichen));
  const moss = smoothstep(0.35, 0.9, n.y.add(m.z.sub(0.5).mul(0.7))).mul(thick).mul(smoothstep(3.6, 0.4, p.y.sub(1.4))).mul(0.6);
  alb.assign(mix(alb, vec3(0.048, 0.062, 0.015).mul(s.h.add(0.6)), moss));
  const nn = bumpUv(n, p, uv, s.slope.mul(thick.mul(0.9)));
  return { albedo: alb, normal: nn, rough: mix(float(0.7), s.rough, thick), ao: aux.x.mul(mix(float(1), s.ao, thick)), f0: float(0.035) };
}

export function plantTree(t: TreeData, origin: THREE.Vector3, layer: LayerName, surf: Surfaces, scene: THREE.Scene, shadows: Shadows, reach: number) {
  const o = vec3(origin.x, origin.y, origin.z);
  return { bark: new Bark(t.bark, o, layer, surf, scene, shadows, reach), leaves: new Leaves(t.leaves, o, scene, shadows, reach) };
}
