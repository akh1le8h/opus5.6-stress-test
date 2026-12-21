// Joinery kit: accumulates boards, turned pieces, tubes and sheets into one mesh with per-vertex material data.
import * as THREE from 'three/webgpu';
import { noise2, noise3, Rng } from '../world/math';

export type P3 = [number, number, number];

/** Surface kinds understood by the prop material. */
export const K = {
  wood: 0, lime: 1, oiled: 2, clay: 3, iron: 4, glaze: 5, cloth: 6, rope: 7, stone: 8, glass: 9, paint: 10, terracotta: 11, plain: 12, brass: 13, wicker: 14, shingle: 15,
} as const;
export type Kind = (typeof K)[keyof typeof K];

export interface Look { kind: Kind; col?: P3; grime?: number }

export class Kit {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  /** kind, seed, edge wear, grime */
  readonly mat: number[] = [];
  readonly idx: number[] = [];
  readonly r: Rng;
  private readonly stack: THREE.Matrix4[] = [new THREE.Matrix4()];

  constructor(seed = 1) { this.r = new Rng(seed); }

  private get m() { return this.stack[this.stack.length - 1]; }

  /** Runs `f` with everything it makes moved and turned. */
  at(p: P3, turn: number | THREE.Euler | THREE.Quaternion, f: () => void, scale = 1) {
    const q = turn instanceof THREE.Quaternion ? turn : new THREE.Quaternion().setFromEuler(typeof turn === 'number' ? new THREE.Euler(0, turn, 0) : turn);
    this.stack.push(this.m.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(...p), q, new THREE.Vector3(scale, scale, scale))));
    f();
    this.stack.pop();
  }

  /** World position of a local point under the current transform. */
  point(p: P3): THREE.Vector3 { return new THREE.Vector3(...p).applyMatrix4(this.m); }

  /**
   * Skins a series of closed loops (each the same length, counter-clockwise seen from the end). Normals are smooth;
   * sharp corners come from chamfers in the loops.
   */
  loft(rings: P3[][], look: Look, o: { uv?: (i: number, j: number) => [number, number]; edge?: (j: number) => number; caps?: boolean; open?: boolean } = {}) {
    const n = rings[0].length, L = rings.length, base = this.pos.length / 3, seed = this.r.next(), closed = !o.open;
    const N = Array.from({ length: L * n }, () => new THREE.Vector3()), mid = new THREE.Vector3();
    rings.forEach((r) => r.forEach((p) => mid.add(new THREE.Vector3(...p)))); mid.divideScalar(L * n);
    let volume = 0;
    const at = (i: number, j: number) => new THREE.Vector3(...rings[i][j]);
    for (let i = 0; i < L - 1; i++) for (let j = 0; j < (closed ? n : n - 1); j++) {
      const k = (j + 1) % n, a = at(i, j), b = at(i, k), c = at(i + 1, j), d = at(i + 1, k);
      const f = b.clone().sub(c).cross(d.clone().sub(a));
      f.negate();
      volume += a.sub(mid).dot(f);
      for (const q of [i * n + j, i * n + k, (i + 1) * n + j, (i + 1) * n + k]) N[q].add(f);
    }
    // Loops may run either way round: a closed body always ends up with its outside out.
    const flip = closed && volume < 0;
    const m3 = new THREE.Matrix3().getNormalMatrix(this.m).multiplyScalar(flip ? -1 : 1), v = new THREE.Vector3();
    const cols = closed ? n + 1 : n;
    for (let i = 0; i < L; i++) for (let j = 0; j < cols; j++) {
      const q = j % n;
      v.set(...rings[i][q]).applyMatrix4(this.m); this.pos.push(v.x, v.y, v.z);
      v.copy(N[i * n + q]).applyMatrix3(m3).normalize(); this.nor.push(v.x, v.y, v.z);
      const t = o.uv ? o.uv(i, j) : [j / n, i]; this.uv.push(t[0], t[1]);
      this.meta(look, seed, o.edge ? o.edge(q) : 0);
    }
    for (let i = 0; i < L - 1; i++) for (let j = 0; j < cols - 1; j++) {
      const a = base + i * cols + j, b = a + 1, c = a + cols, d = c + 1;
      if (flip) this.idx.push(a, b, c, b, d, c); else this.idx.push(a, c, b, b, c, d);
    }
    if (o.caps !== false && closed) { this.cap(rings[0], rings[1], look, seed); this.cap(rings[L - 1], rings[L - 2], look, seed); }
  }

  private cap(ring: P3[], next: P3[], look: Look, seed: number) {
    const c = new THREE.Vector3(), q = new THREE.Vector3();
    ring.forEach((p) => c.add(new THREE.Vector3(...p))); c.divideScalar(ring.length);
    next.forEach((p) => q.add(new THREE.Vector3(...p))); q.divideScalar(next.length);
    const n = c.clone().sub(q).normalize(), base = this.pos.length / 3, m3 = new THREE.Matrix3().getNormalMatrix(this.m);
    const wn = n.clone().applyMatrix3(m3).normalize();
    for (const p of [[c.x, c.y, c.z] as P3, ...ring]) {
      const w = new THREE.Vector3(...p).applyMatrix4(this.m);
      this.pos.push(w.x, w.y, w.z); this.nor.push(wn.x, wn.y, wn.z);
      this.uv.push((p[0] + p[2]) * 0.6, (p[1] - p[2]) * 0.12); this.meta(look, seed, 0.55);
    }
    const a = new THREE.Vector3(...ring[0]).sub(c), b = new THREE.Vector3(...ring[1]).sub(c), flip = a.cross(b).dot(n) < 0;
    for (let i = 0; i < ring.length; i++) { const j = (i + 1) % ring.length; if (flip) this.idx.push(base, base + 1 + j, base + 1 + i); else this.idx.push(base, base + 1 + i, base + 1 + j); }
  }

  private meta(l: Look, seed: number, edge: number) {
    this.col.push(...(l.col ?? [1, 1, 1])); this.mat.push(l.kind, seed, edge, l.grime ?? 0);
  }

  /**
   * A sawn board from a to b. `up` is the direction its thickness points; width runs across.
   * Slightly cupped, bent and uneven, with softened edges.
   */
  board(a: P3, b: P3, up: P3, width: number, thick: number, look: Look, o: { rough?: number; taper?: number; bevel?: number; /** end cuts: metres along the board per metre upwards */ cut?: [number, number] } = {}) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
    d.normalize();
    const u = new THREE.Vector3(...up), s = d.clone().cross(u).normalize();
    u.copy(s).cross(d).normalize();
    const n = Math.max(1, Math.round(len / 0.42)), k = o.rough ?? 1, bv = Math.min(o.bevel ?? 0.004, thick * 0.3, width * 0.3), sd = this.r.next() * 999;
    const u0 = this.r.next() * 7, v0 = this.r.next() * 7;
    const rings: P3[][] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = t * len, w = (width / 2) * (1 - (1 - (o.taper ?? 1)) * t) * (1 + 0.012 * k * noise2(x * 2.1, sd, 1)), h = (thick / 2) * (1 + 0.05 * k * noise2(x * 1.7, sd, 2));
      const bow = 0.0035 * k * noise2(x * 0.7, sd, 3), side = 0.003 * k * noise2(x * 0.6, sd, 4), cup = 0.0016 * k * noise2(sd, x * 0.3, 5) * Math.min(1, width * 6), twist = 0.012 * k * noise2(x * 0.4, sd, 6);
      const ring: P3[] = [];
      // Three points per side: chamfer, middle, chamfer.
      for (const [q, h0] of [[-1 + bv / w, -1], [0, -1], [1 - bv / w, -1], [1, -1 + bv / h], [1, 0], [1, 1 - bv / h], [1 - bv / w, 1], [0, 1], [-1 + bv / w, 1], [-1, 1 - bv / h], [-1, 0], [-1, -1 + bv / h]]) {
        const y = h0 * h + bow + cup * (q * q - 0.4) * 2 + twist * q * w, z = q * w + side;
        const x2 = o.cut ? x + z * Math.sign(s.y) * (o.cut[0] * (1 - t) + o.cut[1] * t) : x;
        const p = A.clone().addScaledVector(d, x2).addScaledVector(u, y).addScaledVector(s, z);
        ring.push([p.x, p.y, p.z]);
      }
      rings.push(ring);
    }
    // Perimeter coordinate in metres, so grain keeps its scale on every face.
    const per = [-width / 2, 0, width / 2, width / 2, width / 2 + thick / 2, width / 2 + thick, width / 2 + thick, width + thick, width * 1.5 + thick, width * 1.5 + thick, width * 1.5 + thick * 1.5, width * 1.5 + thick * 2, width * 1.5 + thick * 2];
    this.loft(rings, look, { uv: (i, j) => [u0 + per[j], v0 + (i / n) * len], edge: (j) => (j % 3 === 1 ? 0 : 1) });
  }

  /** Turned piece: profile of (radius, height) pairs spun about y. */
  lathe(profile: [number, number][], look: Look, o: { seg?: number; wobble?: number; open?: boolean } = {}) {
    const seg = o.seg ?? 22, sd = this.r.next() * 99, k = o.wobble ?? 0.004;
    const rings = profile.map(([r, y]) => Array.from({ length: seg }, (_, j): P3 => {
      const a = (-j / seg) * 6.2832, q = Math.max(r, 0.0004) * (1 + k * 4 * noise3(Math.cos(a) * 1.5, Math.sin(a) * 1.5, y * 9 + sd, 3));
      return [Math.cos(a) * q, y, Math.sin(a) * q];
    }));
    let v = 0;
    const vs = profile.map((p, i) => (i ? (v += Math.hypot(p[0] - profile[i - 1][0], p[1] - profile[i - 1][1])) : 0));
    const rm = Math.max(...profile.map((p) => p[0]));
    this.loft(rings, look, { uv: (i, j) => [(j / seg) * 6.2832 * rm, vs[i]], caps: !o.open });
  }

  /** Round bar, pole, rope or pipe along a path; radius may vary. */
  tube(path: P3[], radius: number | ((t: number) => number), look: Look, seg = 10, rough = 0) {
    const n = path.length, rings: P3[][] = [], sd = this.r.next() * 99;
    const V = path.map((p) => new THREE.Vector3(...p));
    let nr = new THREE.Vector3(), v = 0;
    const vs: number[] = [];
    for (let i = 0; i < n; i++) {
      const t = V[Math.min(i + 1, n - 1)].clone().sub(V[Math.max(i - 1, 0)]).normalize();
      if (i === 0) nr = (Math.abs(t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).cross(t).normalize(); else nr.addScaledVector(t, -nr.dot(t)).normalize();
      if (i) v += V[i].distanceTo(V[i - 1]);
      vs.push(v);
      const b = t.clone().cross(nr), R = typeof radius === 'number' ? radius : radius(i / Math.max(1, n - 1));
      rings.push(Array.from({ length: seg }, (_, j): P3 => {
        const a = (j / seg) * 6.2832, q = R * (1 + rough * noise3(Math.cos(a) * 1.4, Math.sin(a) * 1.4, v * 3 + sd, 9)), p = V[i].clone().addScaledVector(nr, Math.cos(a) * q).addScaledVector(b, Math.sin(a) * q);
        return [p.x, p.y, p.z];
      }));
    }
    const R0 = typeof radius === 'number' ? radius : radius(0.5), u0 = this.r.next() * 5;
    this.loft(rings, look, { uv: (i, j) => [u0 + (j / seg) * 6.2832 * R0, vs[i]] });
  }

  /** Two-sided sheet from a function of (u, v); thickness only matters for shading, which is per side. */
  sheet(nu: number, nv: number, f: (u: number, v: number) => P3, look: Look, size: [number, number], thick = 0.004) {
    const p = Array.from({ length: nv + 1 }, (_, j) => Array.from({ length: nu + 1 }, (_, i) => new THREE.Vector3(...f(i / nu, j / nv))));
    const nrm = (i: number, j: number) => p[Math.min(j + 1, nv)][i].clone().sub(p[Math.max(j - 1, 0)][i]).cross(p[j][Math.min(i + 1, nu)].clone().sub(p[j][Math.max(i - 1, 0)])).normalize();
    // A closed loop per row: along the front, back along the rear.
    const rings: P3[][] = [];
    for (let j = 0; j <= nv; j++) {
      const row: P3[] = [];
      for (let i = 0; i <= nu; i++) { const q = p[j][i].clone().addScaledVector(nrm(i, j), thick / 2); row.push([q.x, q.y, q.z]); }
      for (let i = nu; i >= 0; i--) { const q = p[j][i].clone().addScaledVector(nrm(i, j), -thick / 2); row.push([q.x, q.y, q.z]); }
      rings.push(row);
    }
    this.loft(rings, look, { uv: (i, j) => [(j <= nu ? j / nu : (2 * nu + 1 - j) / nu) * size[0], (i / nv) * size[1]] });
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('col', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('mat', new THREE.BufferAttribute(new Float32Array(this.mat), 4));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.idx), 1));
    return g;
  }
}
