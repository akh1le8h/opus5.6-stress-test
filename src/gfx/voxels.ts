// Coarse voxel copy of the hut and its surroundings, for tracing light where the camera cannot see.
import * as THREE from 'three/webgpu';
import { abs, any, Break, float, Fn, If, int, ivec3, length, Loop, min, select, sign, step, texture3D, vec3, type N } from './tsl';

export interface VoxelBox { x0: number; y0: number; z0: number; nx: number; ny: number; nz: number; s: number }
const B = 4;

export class Voxels {
  private readonly data: Uint8Array;
  private readonly sum: Float32Array;
  private fine!: THREE.Data3DTexture;
  private coarse!: THREE.Data3DTexture;

  constructor(readonly box: VoxelBox) {
    const n = box.nx * box.ny * box.nz;
    this.data = new Uint8Array(n * 4);
    this.sum = new Float32Array(n * 4);
  }

  private add(x: number, y: number, z: number, c: readonly number[], w = 1) {
    const b = this.box, i = Math.floor((x - b.x0) / b.s), j = Math.floor((y - b.y0) / b.s), k = Math.floor((z - b.z0) / b.s);
    if (i < 0 || j < 0 || k < 0 || i >= b.nx || j >= b.ny || k >= b.nz) return;
    const o = ((k * b.ny + j) * b.nx + i) * 4;
    this.sum[o] += c[0] * w; this.sum[o + 1] += c[1] * w; this.sum[o + 2] += c[2] * w; this.sum[o + 3] += w;
  }

  point(x: number, y: number, z: number, c: readonly number[]) { this.add(x, y, z, c, 0.02); }

  /** Marks every voxel a mesh touches. `color(v)` is the mean albedo at a vertex. */
  mesh(pos: ArrayLike<number>, idx: ArrayLike<number>, color: (v: number) => readonly number[]) {
    const h = this.box.s * 0.55;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const n = Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz)) / h)), col = color(idx[t]);
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const p = i / n, q = j / n; this.add(pos[a] + ux * p + vx * q, pos[a + 1] + uy * p + vy * q, pos[a + 2] + uz * p + vz * q, col); }
    }
  }

  ground(height: (x: number, z: number) => number, color: (x: number, z: number) => readonly number[]) {
    const b = this.box;
    for (let k = 0; k < b.nz; k++) for (let i = 0; i < b.nx; i++) {
      const x = b.x0 + (i + 0.5) * b.s, z = b.z0 + (k + 0.5) * b.s, y = height(x, z), c = color(x, z);
      for (let q = 0; q < 3; q++) this.add(x, y - b.s * (q + 0.3), z, c);
    }
  }

  finish() {
    const { nx, ny, nz } = this.box, n = nx * ny * nz, cx = Math.ceil(nx / B), cy = Math.ceil(ny / B), cz = Math.ceil(nz / B), c = new Uint8Array(cx * cy * cz);
    for (let i = 0; i < n; i++) {
      const w = this.sum[i * 4 + 3];
      if (w <= 0) continue;
      for (let q = 0; q < 3; q++) this.data[i * 4 + q] = Math.round(255 * Math.sqrt(Math.min(1, this.sum[i * 4 + q] / w)));
      this.data[i * 4 + 3] = 255;
      const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny));
      c[(Math.floor(z / B) * cy + Math.floor(y / B)) * cx + Math.floor(x / B)] = 255;
    }
    const make = (d: Uint8Array, a: number, b: number, e: number, f: THREE.PixelFormat, name: string) => {
      const t = new THREE.Data3DTexture(d as Uint8Array<ArrayBuffer>, a, b, e);
      t.format = f; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.NearestFilter; t.unpackAlignment = 1; t.name = name; t.needsUpdate = true;
      return t;
    };
    this.fine = make(this.data, nx, ny, nz, THREE.RGBAFormat, 'voxels.fine');
    this.coarse = make(c, cx, cy, cz, THREE.RedFormat, 'voxels.coarse');
  }

  /** Walks a ray through the grid; call inside a shader function. Distances are metres, `hit` is 0 or 1. */
  trace(o: N, d: N, steps: number) {
    const b = this.box;
    const p = o.sub(vec3(b.x0, b.y0, b.z0)).div(b.s).toVar(), dir = select(abs(d).lessThan(vec3(1e-4)), vec3(1e-4), d).toVar();
    const inv = vec3(1).div(dir).toVar(), fwd = step(vec3(0), dir).toVar(), dim = vec3(b.nx, b.ny, b.nz);
    const t = float(0).toVar(), hit = float(0).toVar(), alb = vec3(0).toVar(), n = vec3(0, 1, 0).toVar();
    Loop({ start: int(0), end: int(steps), type: 'int', condition: '<', name: 'vt' }, () => {
      const q = p.add(dir.mul(t)).toVar();
      If(any(q.lessThan(vec3(0))).or(any(q.greaterThanEqual(dim))), () => { Break(); });
      const full = texture3D(this.coarse as N).load(ivec3(q.div(B))).x.greaterThan(0.5).toVar();
      const size = select(full, float(1), float(B)).toVar(), cell = q.div(size).floor().toVar();
      If(full, () => {
        const v = texture3D(this.fine as N).load(ivec3(cell)).toVar();
        If(v.w.greaterThan(0.5), () => { hit.assign(1); alb.assign(v.xyz.mul(v.xyz)); Break(); });
      });
      const e = cell.add(fwd).mul(size).sub(p).mul(inv).toVar(), m = min(e.x, min(e.y, e.z)).toVar();
      n.assign(sign(dir).negate().mul(vec3(step(e.x, m), step(e.y, m), step(e.z, m))));
      t.assign(m.max(t).add(0.004));
    });
    return { t: t.mul(b.s), hit, albedo: alb, n: n.normalize() };
  }

  /** 1 when nothing solid lies between two points. */
  visible(a: N, c: N, steps: number): N {
    return Fn(() => {
      const d = c.sub(a).toVar(), l = length(d).toVar(), r = this.trace(a, d.div(l), steps);
      return select(r.hit.lessThan(0.5).or(r.t.greaterThan(l.sub(this.box.s * 1.6))), float(1), float(0));
    })();
  }

  /** 0 at the edge of the box, 1 from `m` metres inside. */
  inside(p: N, m: number): N {
    const b = this.box, a = p.sub(vec3(b.x0, b.y0, b.z0)), c = vec3(b.x0 + b.nx * b.s, b.y0 + b.ny * b.s, b.z0 + b.nz * b.s).sub(p);
    return min(min(a.x, min(a.y, a.z)), min(c.x, min(c.y, c.z))).div(m).clamp(0, 1);
  }
}
