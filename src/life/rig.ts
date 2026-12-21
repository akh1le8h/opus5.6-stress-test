// Skeletons and instanced skinning. Bone matrices for all individuals of a kind live in one float texture,
// this frame's and last frame's, so motion vectors stay exact.
import * as THREE from 'three/webgpu';
import { attribute, float, Fn, instanceIndex, int, ivec2, mat4, normalize, textureLoad, varyingProperty, vec2, vec3, vec4, type N } from '../gfx/tsl';
import { shadowMaterial, surfaceMaterial, type Surface } from '../gfx/gbuffer';
import type { Shadows } from '../gfx/shadows';

export interface Joint { name: string; parent: string | null; at: [number, number, number] }

/** Joints with positions in the model's rest pose; every rest rotation is identity. */
export class Skeleton {
  readonly index = new Map<string, number>();
  readonly parent: number[] = [];
  readonly rest: THREE.Vector3[] = [];
  constructor(readonly joints: Joint[]) {
    joints.forEach((j, i) => { this.index.set(j.name, i); this.parent.push(j.parent === null ? -1 : this.index.get(j.parent)!); this.rest.push(new THREE.Vector3(...j.at)); });
  }
  get size() { return this.joints.length; }
}

/** One individual's pose: a rotation per joint (and offset, rarely), plus where it stands. */
export class Pose {
  readonly rot: THREE.Quaternion[];
  readonly shift: THREE.Vector3[];
  readonly world: THREE.Matrix4[];
  readonly root = new THREE.Matrix4();
  visible = true;
  /** World matrices are written from outside; `solve` leaves them alone. */
  direct = false;
  constructor(readonly sk: Skeleton) {
    this.rot = sk.joints.map(() => new THREE.Quaternion()); this.shift = sk.joints.map(() => new THREE.Vector3()); this.world = sk.joints.map(() => new THREE.Matrix4());
  }
  /** Rotation of a joint in Euler angles about its parent's axes. */
  set(name: string, x: number, y: number, z: number, order: THREE.EulerOrder = 'XYZ') { this.rot[this.sk.index.get(name)!].setFromEuler(_e.set(x, y, z, order)); return this; }
  q(name: string) { return this.rot[this.sk.index.get(name)!]; }
  offset(name: string) { return this.shift[this.sk.index.get(name)!]; }
  place(p: THREE.Vector3, yaw: number, scale = 1, tilt?: THREE.Quaternion) { _q.setFromAxisAngle(UP, yaw); if (tilt) _q.premultiply(tilt); this.root.compose(p, _q, _s.setScalar(scale)); return this; }
  solve() {
    if (this.direct) return;
    const { sk } = this;
    for (let i = 0; i < sk.size; i++) {
      const p = sk.parent[i], o = _v.copy(sk.rest[i]);
      if (p >= 0) o.sub(sk.rest[p]);
      o.add(this.shift[i]);
      _m.compose(o, this.rot[i], ONE);
      this.world[i].multiplyMatrices(p >= 0 ? this.world[p] : this.root, _m);
    }
  }
  /** World position of a point given in rest coordinates and attached to a joint. */
  point(name: string, p: THREE.Vector3, out = new THREE.Vector3()) { const i = this.sk.index.get(name)!; return out.copy(p).sub(this.sk.rest[i]).applyMatrix4(this.world[i]); }
}
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);

/** Mesh under construction, with up to two bones per vertex. */
export class Flesh {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly uv: number[] = []; readonly col: number[] = []; readonly bone: number[] = []; readonly idx: number[] = [];
  constructor(readonly sk: Skeleton) {}

  vert(p: ArrayLike<number>, n: ArrayLike<number>, uv: [number, number], col: ArrayLike<number>, a: string, b = a, w = 1) {
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(...uv); this.col.push(col[0], col[1], col[2], col[3] ?? 0);
    this.bone.push(this.sk.index.get(a)!, this.sk.index.get(b)!, w, 1 - w);
    return this.pos.length / 3 - 1;
  }

  /** Grid surface with smooth normals. `f` gives position, colour (a = material tag) and bones. */
  grid(nu: number, nv: number, f: (u: number, v: number) => { p: [number, number, number]; c: [number, number, number, number?]; b: [string, string?, number?] }, o: { closed?: boolean; flip?: boolean } = {}) {
    const g = Array.from({ length: nv + 1 }, (_, j) => Array.from({ length: nu + 1 }, (_, i) => f(i / nu, j / nv)));
    const P = (i: number, j: number) => new THREE.Vector3(...g[j][i].p);
    let flip = !!o.flip;
    if (o.closed && o.flip === undefined) {
      // A closed skin knows its own inside: the enclosed volume must come out positive.
      const mid = new THREE.Vector3();
      g.forEach((r) => r.forEach((q) => mid.add(new THREE.Vector3(...q.p)))); mid.divideScalar((nu + 1) * (nv + 1));
      let vol = 0;
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) vol += P(i, j).sub(mid).dot(P(i + 1, j).sub(P(i, j + 1)).cross(P(i + 1, j + 1).sub(P(i, j))));
      flip = vol < 0;
    }
    const at: number[][] = [];
    for (let j = 0; j <= nv; j++) { at.push([]); for (let i = 0; i <= nu; i++) {
      const l = o.closed && i === 0 ? nu - 1 : Math.max(0, i - 1), r = o.closed && i === nu ? 1 : Math.min(nu, i + 1);
      const du = P(r, j).sub(P(l, j)), dv = P(i, Math.min(nv, j + 1)).sub(P(i, Math.max(0, j - 1)));
      const n = du.cross(dv).normalize();
      if (n.lengthSq() < 0.5) n.copy(P(i, j === 0 ? 1 : nv - 1).sub(P(i, j)).negate().normalize());
      if (flip) n.negate();
      const { p, c, b } = g[j][i];
      at[j].push(this.vert(p, [n.x, n.y, n.z], [i / nu, j / nv], c as number[], b[0], b[1] ?? b[0], b[2] ?? 1));
    } }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = at[j][i], b = at[j][i + 1], c = at[j + 1][i], d = at[j + 1][i + 1]; if (flip) this.idx.push(a, c, b, b, c, d); else this.idx.push(a, b, c, b, d, c); }
  }

  /** Tapering limb through points with radii. */
  limb(points: { p: [number, number, number]; r: number; b: [string, string?, number?] }[], c: [number, number, number, number?], seg = 8, flat = 1, fine = 1) {
    let path = points;
    if (fine > 1) {
      // Smooth curve through the points, and a dome over each end.
      const cr = (a: number, b: number, d: number, e: number, t: number) => 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t);
      path = [];
      for (let i = 0; i < points.length - 1; i++) for (let k = 0; k < fine; k++) {
        const q = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(points.length - 1, i + 2)]], t = k / fine, g = (f: (x: (typeof q)[0]) => number) => cr(f(q[0]), f(q[1]), f(q[2]), f(q[3]), t);
        path.push({ p: [g((x) => x.p[0]), g((x) => x.p[1]), g((x) => x.p[2])], r: Math.max(g((x) => x.r), 1e-5), b: t < 0.5 ? points[i].b : points[i + 1].b });
      }
      path.push(points[points.length - 1]);
      const dome = (end: (typeof points)[0], next: (typeof points)[0]) => { const d = new THREE.Vector3(...end.p).sub(new THREE.Vector3(...next.p)).normalize(); return [0.5, 0.87, 0.995].map((s) => ({ p: [end.p[0] + d.x * end.r * s, end.p[1] + d.y * end.r * s, end.p[2] + d.z * end.r * s] as [number, number, number], r: end.r * Math.sqrt(1 - s * s), b: end.b })); };
      path = [...dome(path[0], path[1]).reverse(), ...path, ...dome(path[path.length - 1], path[path.length - 2])];
    }
    const V = path.map((q) => new THREE.Vector3(...q.p)), rows: { p: [number, number, number]; b: [string, string?, number?] }[][] = [];
    let nr = new THREE.Vector3();
    V.forEach((v, i) => {
      const t = V[Math.min(i + 1, V.length - 1)].clone().sub(V[Math.max(0, i - 1)]).normalize();
      if (i === 0) nr = (Math.abs(t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).cross(t).normalize(); else nr.addScaledVector(t, -nr.dot(t)).normalize();
      const b = t.clone().cross(nr);
      rows.push(Array.from({ length: seg + 1 }, (_, k) => { const a = (k / seg) * 6.2832, q = v.clone().addScaledVector(nr, Math.cos(a) * path[i].r).addScaledVector(b, Math.sin(a) * path[i].r * flat); return { p: [q.x, q.y, q.z] as [number, number, number], b: path[i].b }; }));
    });
    this.grid(seg, V.length - 1, (u, w) => { const r = rows[Math.round(w * (V.length - 1))][Math.round(u * seg)]; return { p: r.p, c, b: r.b }; }, { closed: true });
  }

  geometry(): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry(), a = (d: number[], n: number) => new THREE.BufferAttribute(new Float32Array(d), n);
    g.setAttribute('position', a(this.pos, 3)); g.setAttribute('normal', a(this.nor, 3)); g.setAttribute('uv', a(this.uv, 2)); g.setAttribute('col', a(this.col, 4)); g.setAttribute('bone', a(this.bone, 4));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.idx), 1));
    return g;
  }
}

export interface SkinInput { p: N; n: N; l: N; uv: N; col: N; id: N }

export class Herd {
  readonly mesh: THREE.Mesh;
  private readonly tex: THREE.DataTexture;
  private readonly data: Float32Array;
  private readonly row: number;
  private started = false;

  constructor(name: string, flesh: Flesh, readonly poses: Pose[], look: (i: SkinInput) => Surface, scene: THREE.Scene, shadows: Shadows | null,
    o: { side?: THREE.Side; cascades?: number[]; lamp?: boolean; alpha?: (i: SkinInput) => N } = {}) {
    const B = flesh.sk.size, n = poses.length;
    this.row = B * 12;
    this.data = new Float32Array(B * 3 * 4 * n * 2);
    this.tex = new THREE.DataTexture(this.data as Float32Array<ArrayBuffer>, B * 3, n * 2, THREE.RGBAFormat, THREE.FloatType);
    this.tex.name = `${name}.bones`;
    const g = flesh.geometry();
    g.instanceCount = n;
    const v = (k: string, t: string) => varyingProperty(t, `${name}_${k}`);
    const vP = v('p', 'vec3'), vN = v('n', 'vec3'), vL = v('l', 'vec3'), vU = v('u', 'vec2'), vC = v('c', 'vec4'), vI = v('i', 'float');
    const bone = (k: N, old: number): N => {
      const x = int(k).mul(3), y = int(instanceIndex).mul(2).add(old);
      const r = [0, 1, 2].map((i) => textureLoad(this.tex, ivec2(x.add(i), y)));
      return mat4(vec4(r[0].x, r[1].x, r[2].x, 0), vec4(r[0].y, r[1].y, r[2].y, 0), vec4(r[0].z, r[1].z, r[2].z, 0), vec4(r[0].w, r[1].w, r[2].w, 1));
    };
    const place = (full: boolean) => {
      const p = attribute('position', 'vec3'), b = attribute('bone', 'vec4');
      const at = (m0: N, m1: N, q: N): N => m0.mul(q).mul(b.z).add(m1.mul(q).mul(b.w)).xyz;
      const m0 = bone(b.x, 0).toVar(), m1 = bone(b.y, 0).toVar(), w = at(m0, m1, vec4(p, 1)).toVar();
      vU.assign(attribute('uv', 'vec2')); vL.assign(p); vI.assign(float(instanceIndex));
      if (!full) return { position: w, prev: w };
      vP.assign(w); vN.assign(at(m0, m1, vec4(attribute('normal', 'vec3'), 0))); vC.assign(attribute('col', 'vec4'));
      return { position: w, prev: at(bone(b.x, 1), bone(b.y, 1), vec4(p, 1)) };
    };
    const input: SkinInput = { p: vP, n: normalize(vN), l: vL, uv: vU, col: vC, id: vI };
    this.mesh = new THREE.Mesh(g, surfaceMaterial({ name, side: o.side ?? THREE.FrontSide, vertex: () => place(true), surface: () => look(input), alpha: o.alpha?.(input) }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    if (shadows) {
      const s = new THREE.Mesh(g, shadowMaterial(name, Fn(() => shadows.clip.mul(vec4(place(false).position, 1)))(), THREE.DoubleSide, o.alpha?.(input)));
      s.frustumCulled = false;
      s.userData.cascades = o.cascades ?? [0, 1, 2];
      s.userData.lamp = o.lamp;
      shadows.scene.add(s);
    }
  }

  /** Uploads all poses. */
  commit() {
    const { data, row } = this;
    this.poses.forEach((p, i) => {
      const cur = i * 2 * row, old = cur + row;
      data.copyWithin(old, cur, cur + row);
      if (p.visible) p.solve();
      for (let k = 0; k < p.sk.size; k++) {
        const o = cur + k * 12;
        if (!p.visible) { data.fill(0, o, o + 12); data[o + 7] = -90; continue; }
        const e = p.world[k].elements, r = p.sk.rest[k];
        for (let a = 0; a < 3; a++) { data[o + a * 4] = e[a]; data[o + a * 4 + 1] = e[4 + a]; data[o + a * 4 + 2] = e[8 + a]; data[o + a * 4 + 3] = e[12 + a] - (e[a] * r.x + e[4 + a] * r.y + e[8 + a] * r.z); }
      }
      if (!this.started) data.copyWithin(old, cur, cur + row);
    });
    this.started = true;
    this.tex.needsUpdate = true;
  }
}
void vec2; void vec3;
