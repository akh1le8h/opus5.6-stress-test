// Things that stop a walker: walls, furniture, posts, trunk, boat, people. All upright, all cheap.
import type { BarkData } from './treegen';
import { DECK, fromHut, fromJetty, JETTY_LEN, toHut, toJetty, type Floor } from './floor';
import { BOAT, HUT, LAUNDRY, TREE } from './layout';

type Frame = 'hut' | 'jetty';
interface Box { f: Frame; x0: number; x1: number; z0: number; z1: number; y0: number; y1: number }
interface Post { x: number; z: number; r: number; y0: number; y1: number }
interface Bar { ax: number; az: number; bx: number; bz: number; r: number; y0: number; y1: number }

const F = HUT.floor;
const box = (f: Frame, x0: number, x1: number, z0: number, z1: number, y0 = -0.1, y1 = 2.6): Box => ({ f, x0, x1, z0, z1, y0: f === 'hut' ? F + y0 : y0, y1: f === 'hut' ? F + y1 : y1 });
const post = (x: number, z: number, r: number, y0: number, y1: number): Post => ({ x, z, r, y0, y1 });
const inHut = (x: number, z: number, r: number, y1: number, y0 = -0.1): Post => post(...fromHut(x, z), r, F + y0, F + y1);

const BOXES: Box[] = [
  // walls, with the doorway left open
  box('hut', -3.1, -3, -4.1, 0.26), box('hut', -3.1, -3, 1.24, 4.1), box('hut', 3, 3.1, -4.1, 4.1), box('hut', -3.1, 3.1, -4.1, -4), box('hut', -3.1, 3.1, 4, 4.1),
  // porch rails, and the stone footing seen from the sand
  box('hut', -5.05, -4.97, -3.93, -1.35, -0.1, 0.86), box('hut', -5.05, -4.97, 1.78, 3.93, -0.1, 0.86), box('hut', -5.01, -3, -3.97, -3.89, -0.1, 0.86), box('hut', -5.01, -3, 3.89, 3.97, -0.1, 0.86), box('hut', -5.12, 3.1, -4.1, 4.1, -2, -0.5),
  // furniture
  box('hut', -2.6, -1.8, -2.76, -1.44, 0, 0.75), box('hut', -0.4, 1.1, -4, -3.47, 0, 0.86), box('hut', 1.31, 2.8, -3.7, -2.72, 0, 0.72), box('hut', 0.74, 1.08, -3.46, -2.92, 0, 0.3), box('hut', 1.5, 2.92, 1.84, 3.9, 0, 0.6), box('hut', 1.67, 2.57, 1.2, 1.64, 0, 0.36), box('hut', -3, -1.42, 3.36, 4, 0, 2.2),
  box('hut', -3.66, -3.1, -2.36, -0.76, 0, 0.9), box('hut', -3.7, -3.14, 2.46, 3.04, 0, 0.4),
  // net rack in the yard
  box('hut', -7.95, -7.05, -4.1, -3.98, -1, 0.85), box('hut', -7.95, -7.05, -1.97, -1.85, -1, 0.85), box('hut', -7.58, -7.42, -4.3, -1.65, -1, 0.85),
  // jetty, for someone wading beside or under it
  box('jetty', -0.45, JETTY_LEN + 0.02, -0.78, 0.78, DECK - 0.4, DECK - 0.02),
];
const TALL: [number, number][] = [[4.39, -0.65], [8.43, 0.65], [12.47, -0.65], [14.51, 0.65], [14.51, -0.65]];
const POSTS: Post[] = [
  inHut(-1.32, -1.8, 0.2, 0.9), inHut(-2.0, -0.98, 0.2, 0.9), inHut(-3.45, 3.55, 0.2, 0.3), inHut(-3.95, 3.6, 0.2, 0.3), inHut(-4.68, 3.58, 0.28, 0.75), inHut(-3.36, -3.62, 0.22, 0.4), inHut(-3.95, -3.66, 0.16, 0.4),
  inHut(-4.86, 1.95, 0.12, 0.5), inHut(-4.84, 2.28, 0.1, 0.5), inHut(-4.86, -0.3, 0.12, 0.5), inHut(-6.62, -3.0, 0.17, -0.1, -1),
  ...[-3.93, -1.35, 1.78, 3.93].map((z) => inHut(-5.01, z, 0.07, 2.4)),
  ...Array.from({ length: 8 }, (_, i) => 0.35 + 2.02 * i).flatMap((a) => [-0.65, 0.65].map((b) => post(...fromJetty(a, b), 0.09, -3, DECK - 0.05))),
  ...TALL.map(([a, b]) => post(...fromJetty(a, b), 0.09, 0, DECK + 0.55)), post(...fromJetty(11.9, 0.45), 0.26, DECK, DECK + 0.25), post(...fromJetty(JETTY_LEN - 1.5, 0.42), 0.16, DECK, DECK + 0.4),
  post(LAUNDRY.x0, LAUNDRY.z0, 0.06, 0, 5), post(LAUNDRY.x1, LAUNDRY.z1, 0.06, 0, 5),
];
const leaf = [fromHut(-2.97, 1.228), fromHut(-2.58, 2.09)], bow = [Math.cos(BOAT.yaw) * 1.45, -Math.sin(BOAT.yaw) * 1.45];
const BARS: Bar[] = [
  { ax: leaf[0][0], az: leaf[0][1], bx: leaf[1][0], bz: leaf[1][1], r: 0.03, y0: F, y1: F + 2 },
  { ax: BOAT.x - bow[0], az: BOAT.z - bow[1], bx: BOAT.x + bow[0], bz: BOAT.z + bow[1], r: 0.74, y0: -0.6, y1: 0.7 },
];

export class Solids {
  private readonly trunk: Post[] = [];
  constructor(private readonly floor: Floor, bark: BarkData, yaw: number, y: number) {
    // Slices of the leaning trunk, measured from its own bark.
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let h = 0.35; h < 2.1; h += 0.25) {
      let sx = 0, sz = 0, n = 0; const p: [number, number][] = [];
      for (let i = 0; i < bark.pos.length / 3; i++) if (Math.abs(bark.pos[i * 3 + 1] - h) < 0.13 && bark.aux[i * 3 + 2] > 0.17) { const x = bark.pos[i * 3], z = bark.pos[i * 3 + 2]; p.push([x, z]); sx += x; sz += z; n++; }
      if (n < 12) continue;
      sx /= n; sz /= n; let r = 0; for (const q of p) r += Math.hypot(q[0] - sx, q[1] - sz) / n;
      this.trunk.push({ x: TREE.x + c * sx + s * sz, z: TREE.z - s * sx + c * sz, r: Math.min(r, 0.75), y0: y + h - 0.2, y1: y + h + 0.2 });
    }
  }
  get slices() { return this.trunk.length; }
  /** Middle and thickness of the trunk at a height above the sea. */
  trunkAt(y: number) { return this.trunk.reduce((a, b) => (Math.abs((a.y0 + a.y1) / 2 - y) < Math.abs((b.y0 + b.y1) / 2 - y) ? a : b)); }

  /** Pushes a walker of radius `r`, feet at `y`, out of everything solid. */
  resolve(x: number, z: number, y: number, r: number, people: { x: number; z: number; y: number }[], tall = 1.72, step = 0.42): [number, number] {
    const lo = y + step, hi = y + tall, hit = (y0: number, y1: number) => y1 > lo && y0 < hi;
    for (let pass = 0; pass < 3; pass++) {
      for (const b of BOXES) {
        if (!hit(b.y0, b.y1)) continue;
        const [px, pz] = b.f === 'hut' ? toHut(x, z) : toJetty(x, z), qx = Math.max(b.x0, Math.min(b.x1, px)), qz = Math.max(b.z0, Math.min(b.z1, pz));
        let dx = px - qx, dz = pz - qz, d = Math.hypot(dx, dz);
        if (d >= r) continue;
        let nx: number, nz: number;
        if (d > 1e-6) { nx = qx + (dx / d) * r; nz = qz + (dz / d) * r; } else { const e = [px - b.x0, b.x1 - px, pz - b.z0, b.z1 - pz], k = e.indexOf(Math.min(...e)); nx = k === 0 ? b.x0 - r : k === 1 ? b.x1 + r : px; nz = k === 2 ? b.z0 - r : k === 3 ? b.z1 + r : pz; }
        [x, z] = b.f === 'hut' ? fromHut(nx, nz) : fromJetty(nx, nz); dx = dz = d = 0;
      }
      const round = (cx: number, cz: number, cr: number) => { const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz), m = cr + r; if (d < m && d > 1e-6) { x = cx + (dx / d) * m; z = cz + (dz / d) * m; } };
      for (const p of POSTS) if (hit(p.y0, p.y1)) round(p.x, p.z, p.r);
      for (const p of this.trunk) if (hit(p.y0, p.y1)) round(p.x, p.z, p.r);
      for (const b of BARS) if (hit(b.y0, b.y1)) { const vx = b.bx - b.ax, vz = b.bz - b.az, t = Math.max(0, Math.min(1, ((x - b.ax) * vx + (z - b.az) * vz) / (vx * vx + vz * vz))); round(b.ax + vx * t, b.az + vz * t, b.r); }
      for (const p of people) if (Math.abs(p.y - y) < 1.2) round(p.x, p.z, 0.24);
      // Rock faces too high to step onto.
      let ox = 0, oz = 0, n = 0;
      for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.2832, c = Math.cos(a), s = Math.sin(a), h = this.floor.rock(x + c * r, z + s * r); if (h > lo && h > this.floor.ground.at(x + c * r, z + s * r) + 0.05) { ox -= c; oz -= s; n++; } }
      if (n) { const l = Math.hypot(ox, oz); if (l > 1e-3) { x += (ox / l) * 0.035 * n; z += (oz / l) * 0.035 * n; } }
    }
    return [x, z];
  }
}
