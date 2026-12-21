// Small things lying about: one mesh per kind, instanced, each piece resting on the ground at its own tilt.
import * as THREE from 'three/webgpu';
import { attribute, dot, Fn, normalize, varyingProperty, vec3, vec4, type N } from '../gfx/tsl';
import { U } from '../gfx/frame';
import { swayAt } from '../gfx/wind';
import { shadowMaterial, surfaceMaterial, type Surface } from '../gfx/gbuffer';
import type { Shadows } from '../gfx/shadows';
import { quatRotate } from './tree';
import type { Ground } from './ground';
import { Rng } from './math';

export interface Piece { pos: THREE.Vector3; quat: THREE.Quaternion; scale: number; tint: [number, number, number] }

/** What the material may use. `p` world, `l` object space (unit scale), `t` random per piece. */
export interface PieceInput { p: N; n: N; l: N; ln: N; uv: N; ao: N; t: N; /** metres per object unit */ size: N }

export class Scatter {
  readonly mesh: THREE.Mesh;
  constructor(name: string, geo: THREE.BufferGeometry, items: Piece[], look: (i: PieceInput) => Surface, scene: THREE.Scene, shadows: Shadows | null,
    opt: { side?: THREE.Side; cascades?: number[]; /** how far the top of a unit-high piece swings in the wind, metres */ sway?: number } = {}) {
    const g = new THREE.InstancedBufferGeometry();
    for (const [k, v] of Object.entries(geo.attributes)) g.setAttribute(k, v);
    const n = geo.getAttribute('position').count;
    if (!geo.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (!geo.getAttribute('ao')) g.setAttribute('ao', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
    g.setIndex(geo.index);
    const a = new Float32Array(items.length * 4), q = new Float32Array(items.length * 4), t = new Float32Array(items.length * 3);
    items.forEach((p, i) => { a.set([p.pos.x, p.pos.y, p.pos.z, p.scale], i * 4); q.set([p.quat.x, p.quat.y, p.quat.z, p.quat.w], i * 4); t.set(p.tint, i * 3); });
    g.setAttribute('ia', new THREE.InstancedBufferAttribute(a, 4));
    g.setAttribute('iq', new THREE.InstancedBufferAttribute(q, 4));
    g.setAttribute('it', new THREE.InstancedBufferAttribute(t, 3));
    g.instanceCount = items.length;
    const v = (k: string, type = 'vec3') => varyingProperty(type, `${name}_${k}`);
    const vP = v('p'), vN = v('n'), vL = v('l'), vM = v('m'), vT = v('t'), vU = v('u', 'vec4');
    const place = (full: boolean) => {
      const p = attribute('position', 'vec3'), ia = attribute('ia', 'vec4'), iq = attribute('iq', 'vec4');
      const w = ia.xyz.add(quatRotate(iq, p.mul(ia.w))).toVar();
      const still = w.toVar();
      if (opt.sway) w.assign(still.add(nod(ia, p, U.time, opt.sway)));
      if (full) {
        vP.assign(w); vN.assign(quatRotate(iq, attribute('normal', 'vec3'))); vL.assign(p); vM.assign(attribute('normal', 'vec3')); vT.assign(attribute('it', 'vec3'));
        vU.assign(vec4(attribute('uv', 'vec2'), attribute('ao', 'float'), ia.w));
      }
      return { w, prev: opt.sway ? still.add(nod(ia, p, U.prevTime, opt.sway)) : w };
    };
    const m = surfaceMaterial({
      name, side: opt.side ?? THREE.FrontSide, vertex: () => { const { w, prev } = place(true); return { position: w, prev }; },
      surface: () => look({ p: vP, n: normalize(vN), l: vL, ln: normalize(vM), uv: vU.xy, ao: vU.z, t: vT, size: vU.w }),
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    if (shadows) {
      const s = new THREE.Mesh(g, shadowMaterial(name, Fn(() => shadows.clip.mul(vec4(place(false).w, 1)))(), opt.side ?? THREE.FrontSide));
      s.frustumCulled = false;
      s.userData.cascades = opt.cascades ?? [0, 1];
      shadows.scene.add(s);
    }
  }
}

const nod = (ia: N, p: N, t: N, reach: number): N => {
  const s = swayAt(ia.xz, t, ia.x.mul(3.7).add(ia.z.mul(5.1)), 2.6).mul(p.y.max(0).mul(p.y.max(0)).mul(reach));
  return vec3(s.x, dot(s, s).mul(-3), s.y);
};

const UP = new THREE.Vector3(0, 1, 0);

/** Rests something on the ground: follows the slope, spun at random, tipped a little, sunk by `sink` of its size. */
export function rest(g: Ground, r: Rng, x: number, z: number, scale: number, sink: number, tip: number): Piece {
  const n = g.normalAt(x, z, new THREE.Vector3(), 0.12);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, n);
  q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, r.range(0, 6.2832)));
  q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(r.range(-tip, tip), 0, r.range(-tip, tip))));
  return { pos: new THREE.Vector3(x, g.at(x, z) - sink * scale, z), quat: q, scale, tint: [r.next(), r.next(), r.next()] };
}

/** Rejection-samples places inside a rectangle with probability `p(x, z)`. */
export function sow(r: Rng, count: number, box: [number, number, number, number], p: (x: number, z: number) => number, tries = 60): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < count * tries && out.length < count; i++) {
    const x = r.range(box[0], box[1]), z = r.range(box[2], box[3]);
    if (r.next() < p(x, z)) out.push([x, z]);
  }
  return out;
}

export function gridGeometry(nu: number, nv: number, f: (u: number, v: number) => [number, number, number], ao?: (u: number, v: number) => number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], a: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { pos.push(...f(i / nu, j / nv)); uv.push(i / nu, j / nv); a.push(ao?.(i / nu, j / nv) ?? 1); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const o = j * (nu + 1) + i; idx.push(o, o + 1, o + nu + 1, o + 1, o + nu + 2, o + nu + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('ao', new THREE.BufferAttribute(new Float32Array(a), 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Joins geometries that carry position, normal, uv and ao. */
export function joinGeometry(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], ao: number[] = [], idx: number[] = [];
  for (const g of parts) {
    const base = pos.length / 3, n = g.getAttribute('position').count;
    const take = (k: string, size: number, out: number[], fill: number) => { const at = g.getAttribute(k); for (let i = 0; i < n * size; i++) out.push(at ? at.array[i] : fill); };
    take('position', 3, pos, 0); take('normal', 3, nor, 0); take('uv', 2, uv, 0); take('ao', 1, ao, 1);
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.array[i] + base); else for (let i = 0; i < n; i++) idx.push(base + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('ao', new THREE.BufferAttribute(new Float32Array(ao), 1));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : idx);
  return g;
}
