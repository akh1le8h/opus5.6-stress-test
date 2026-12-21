// What feet can stand on: sand, porch, steps, floorboards, jetty planks and rock tops.
import * as THREE from 'three/webgpu';
import type { Ground } from './ground';
import { HUT, JETTY } from './layout';
import type { MeshData } from './mesher';

const c = Math.cos(HUT.yaw), s = Math.sin(HUT.yaw), L = Math.hypot(JETTY.x1 - JETTY.x0, JETTY.z1 - JETTY.z0), jx = (JETTY.x1 - JETTY.x0) / L, jz = (JETTY.z1 - JETTY.z0) / L;
/** World to hut frame on the ground plane. */
export const toHut = (x: number, z: number): [number, number] => { const dx = x - HUT.x, dz = z - HUT.z; return [c * dx - s * dz, s * dx + c * dz]; };
/** Hut frame to world on the ground plane. */
export const fromHut = (x: number, z: number): [number, number] => [HUT.x + c * x + s * z, HUT.z - s * x + c * z];
/** World to jetty frame: metres along it from the shore, metres to its south side. */
export const toJetty = (x: number, z: number): [number, number] => { const dx = x - JETTY.x0, dz = z - JETTY.z0; return [dx * jx + dz * jz, dx * -jz + dz * jx].map((v, i) => (i ? -v : v)) as [number, number]; };
export const fromJetty = (a: number, b: number): [number, number] => [JETTY.x0 + jx * a + jz * b, JETTY.z0 + jz * a - jx * b];
export const DECK = JETTY.deck - 0.011, PORCH = HUT.floor - 0.033, JETTY_LEN = L;

interface RockTop { x0: number; z0: number; nx: number; nz: number; h: Float32Array }
const CELL = 0.06;

export class Floor {
  private readonly rocks: RockTop[];
  constructor(readonly ground: Ground, rocks: MeshData[]) {
    // Height maps of the rocks as seen from above.
    this.rocks = rocks.map((m) => {
      const b = new THREE.Box3().setFromArray(m.pos as unknown as number[]), nx = Math.ceil((b.max.x - b.min.x) / CELL) + 1, nz = Math.ceil((b.max.z - b.min.z) / CELL) + 1, h = new Float32Array(nx * nz).fill(-99);
      for (let i = 0; i < m.pos.length; i += 3) { const a = Math.round((m.pos[i] - b.min.x) / CELL), q = Math.round((m.pos[i + 2] - b.min.z) / CELL) * nx + a; if (m.pos[i + 1] > h[q]) h[q] = m.pos[i + 1]; }
      // Close pinholes between sparse vertices.
      const g = h.slice();
      for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) { const q = j * nx + i; let mx = h[q]; for (const o of [1, -1, nx, -nx]) mx = Math.max(mx, h[q + o] - 0.03); g[q] = mx; }
      return { x0: b.min.x, z0: b.min.z, nx, nz, h: g };
    });
  }

  rock(x: number, z: number): number {
    let y = -99;
    for (const r of this.rocks) {
      const u = (x - r.x0) / CELL, v = (z - r.z0) / CELL, i = Math.floor(u), j = Math.floor(v);
      if (i < 0 || j < 0 || i >= r.nx - 1 || j >= r.nz - 1) continue;
      const a = u - i, b = v - j, q = j * r.nx + i, h = r.h;
      y = Math.max(y, (h[q] * (1 - a) + h[q + 1] * a) * (1 - b) + (h[q + r.nx] * (1 - a) + h[q + r.nx + 1] * a) * b);
    }
    return y;
  }

  /** Highest surface at a point that is no more than `step` above `from`. */
  at(x: number, z: number, from = 99, step = 0.42): number {
    const g = this.ground.at(x, z), top = from + step, [hx, hz] = toHut(x, z), [a, b] = toJetty(x, z);
    let y = g;
    const put = (h: number) => { if (h <= top && h > y) y = h; };
    if (Math.abs(hz) < 4.03) { if (hx > -3 && hx < 3.02) put(HUT.floor); else if (hx > -5.14 && hx <= -3) put(PORCH); }
    if (hz > 0 && hz < 1.52) { if (hx > -5.51 && hx <= -5.14) put(HUT.floor - 0.182); else if (hx > -5.82 && hx <= -5.51) put(HUT.floor - 0.347); }
    if (a > -0.45 && a < L + 0.02 && Math.abs(b) < 0.77) put(DECK);
    const r = this.rock(x, z);
    put(r);
    return y;
  }
}
