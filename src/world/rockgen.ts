// Weathered granite: a block bounded by joint planes, split by fractures, rounded by the sea, then
// roughened at every scale. Shapes come from broken planes rather than noise, so nothing looks blobby.
import type { RockSpec } from './layout';
import { cellHash, clamp, fbm3, noise3, Rng, sat, smax, smin, smooth } from './math';
import { surfaceNets, type Field, type MeshData } from './mesher';

/**
 * Jointed relief: space is cut into irregular blocks, and each block's face sits at its own depth and tilt.
 * Returns displacement in units of the block size, with grooves along the joints.
 */
const ORDER: number[] = [];
for (let d = 0; d <= 3; d++) for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (Math.abs(i) + Math.abs(j) + Math.abs(k) === d) ORDER.push(i, j, k);
function joints(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let d1 = 9, d2 = 9, cx = 0, cy = 0, cz = 0, px = 0, py = 0, pz = 0;
  for (let q = 0; q < 27; q++) {
    const gx = ix + ORDER[q * 3], gy = iy + ORDER[q * 3 + 1], gz = iz + ORDER[q * 3 + 2];
    // Seeds stay within 0.32 of their cell's middle, so far cells can be ruled out cheaply.
    if (Math.max(Math.abs(x - gx - 0.5), Math.abs(y - gy - 0.5), Math.abs(z - gz - 0.5)) - 0.32 > d2) continue;
    const ox = gx + 0.18 + 0.64 * cellHash(gx, gy, gz + seed * 97), oy = gy + 0.18 + 0.64 * cellHash(gy, gz, gx + seed * 57), oz = gz + 0.18 + 0.64 * cellHash(gz, gx, gy + seed * 31);
    // Between Manhattan and Chebyshev distance: slabs and bricks instead of round cells.
    const ax = Math.abs(x - ox), ay = Math.abs(y - oy), az = Math.abs(z - oz);
    const d = 0.55 * Math.max(ax, ay, az) + 0.45 * Math.sqrt(ax * ax + ay * ay + az * az);
    if (d < d1) { d2 = d1; d1 = d; cx = gx; cy = gy; cz = gz; px = x - ox; py = y - oy; pz = z - oz; } else if (d < d2) d2 = d;
  }
  const h = cellHash(cx * 3 + 1, cy * 5 + 2, cz * 7 + seed), a = cellHash(cx, cz, cy + 9 + seed) - 0.5, b = cellHash(cz, cy, cx + 5 + seed) - 0.5, c = cellHash(cy, cx, cz + 3 + seed) - 0.5;
  const groove = 1 - smooth(0, 0.085, d2 - d1);
  return (h - 0.5) * 0.62 + (px * a + py * b + pz * c) * 0.75 - groove * 0.2;
}

/** Distance field of a rock centred on the origin, unit = metres, resting height already applied. */
export function rockField(s: { r: number; h: number; asp: number; seed: number }): Field {
  const rng = new Rng(s.seed * 7919 + 13), { r, h, asp } = s;
  const planes: [number, number, number, number][] = [];
  const n = 9 + rng.int(4);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.range(-0.35, 0.35), up = i % 3 === 0 ? rng.range(0.35, 0.9) : rng.range(-0.2, 0.32);
    const c = Math.sqrt(1 - up * up);
    planes.push([Math.cos(a) * c, up, Math.sin(a) * c, rng.range(0.74, 1.0)]);
  }
  planes.push([rng.range(-0.22, 0.22), 1, rng.range(-0.22, 0.22), rng.range(0.82, 0.98)]);
  planes.push([rng.range(-0.4, 0.4), 0.8, rng.range(-0.4, 0.4), rng.range(0.92, 1.05)]);
  for (const p of planes) { const l = Math.hypot(p[0], p[1], p[2]); p[0] /= l; p[1] /= l; p[2] /= l; }
  const hh = h * 1.0, sd = s.seed, soft = 0.17;
  const bs = clamp(r * 0.62, 0.35, 1.5);
  const slack = 0.24 * bs + 0.16 * r + 0.12;
  return (x, y, z) => {
    // Low-frequency bending keeps the planes from looking machined.
    const w = 0.11 * r;
    const bx = x + w * noise3(x / r, y / r, z / r, sd), by = y + w * 0.6 * noise3(x / r + 5, y / r, z / r, sd + 1), bz = z + w * noise3(x / r, y / r + 9, z / r, sd + 2);
    const ux = bx / r, uy = by / hh, uz = bz / (r * asp);
    let d = -9;
    for (const p of planes) d = smax(d, ux * p[0] + uy * p[1] + uz * p[2] - p[3], soft);
    const scale = Math.min(r * asp, hh);
    d *= scale;
    // Detail only matters near the surface.
    if (d > slack || d < -slack) return d;
    // Sheeting: near-horizontal partings stand proud or are eaten back.
    const lay = (y + 0.18 * x + 0.07 * z) / (0.34 * Math.max(h, 0.5)) + 0.5 * noise3(x / r, z / r, 3.3, sd + 5);
    const k = Math.floor(lay), t = lay - k, shelf = cellHash(k, sd, 11) - 0.5;
    d += scale * 0.085 * shelf * smooth(0, 0.16, t) * smooth(1, 0.84, t) + scale * 0.05 * Math.exp(-(Math.min(t, 1 - t) ** 2) / 0.0022);
    d -= joints(bx / bs, by / (bs * 0.72), bz / bs, sd) * bs * 0.2;
    d -= joints(bx / (bs * 0.37) + 7, by / (bs * 0.29), bz / (bs * 0.37), sd + 3) * bs * 0.052;
    // The sea has worn the lower part smooth and cut a shallow notch just above mean water.
    const wear = 1 - 0.55 * smooth(0.9, 0.1, y);
    d -= (fbm3(x / (r * 0.3), y / (r * 0.3), z / (r * 0.3), 4, sd + 21, 0.55) * 0.045 * r + fbm3(x * 5.5, y * 5.5, z * 5.5, 3, sd + 23, 0.6) * 0.02) * wear;
    // Weathering pits on faces that stay damp.
    const pit = noise3(x * 3.1, y * 3.1, z * 3.1, sd + 31);
    d += 0.05 * r * 0.4 * sat((pit - 0.42) * 3.2) * smooth(0.2, 0.7, y);
    return d;
  };
}

export function buildRock(s: RockSpec & { groundY: number }): MeshData {
  const f = rockField(s);
  const c = Math.cos(s.yaw), n = Math.sin(s.yaw), sink = 0.34 * s.h + 0.16;
  const R = s.r * 1.22, top = s.h * 1.2;
  const cell = clamp(s.r / 44, 0.0135, 0.062);
  // Work in rock space, where the ground is at y = 0 and the rock is buried to `sink`.
  const g: Field = (x, y, z) => f(x, (y + sink * 0.4) * 1.0, z);
  const m = surfaceNets(g, [-R, -sink, -R], [R, top, R], cell, 1.9);
  for (let i = 0; i < m.pos.length; i += 3) {
    const x = m.pos[i], z = m.pos[i + 2], nx = m.nor[i], nz = m.nor[i + 2];
    // Where it meets the ground, light has less room to get in.
    const y = m.pos[i + 1];
    m.ao[i / 3] *= 0.45 + 0.55 * smooth(-0.12, 0.42 * Math.min(1, s.h), y);
    m.pos[i] = s.x + c * x + n * z; m.pos[i + 2] = s.z - n * x + c * z; m.pos[i + 1] = y + s.groundY;
    m.nor[i] = c * nx + n * nz; m.nor[i + 2] = -n * nx + c * nz;
  }
  return m;
}
void smin;
