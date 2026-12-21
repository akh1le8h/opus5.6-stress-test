// Turns a signed distance function into a mesh (surface nets), with exact normals and baked occlusion.
export type Field = (x: number, y: number, z: number) => number;
export interface MeshData { pos: Float32Array; nor: Float32Array; ao: Float32Array; idx: Uint32Array }

/**
 * @param f distance-like field, negative inside
 * @param lip how fast `f` can change per metre; lets empty blocks be skipped
 */
export function surfaceNets(f: Field, min: [number, number, number], max: [number, number, number], cell: number, lip = 1.6): MeshData {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1, ny = Math.ceil((max[1] - min[1]) / cell) + 1, nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const val = new Float32Array(nx * ny * nz).fill(1e9);
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  // Coarse pass: only blocks that can contain the surface are sampled finely.
  const B = 8, reach = B * cell * 0.87 * lip;
  for (let kb = 0; kb < nz; kb += B) for (let jb = 0; jb < ny; jb += B) for (let ib = 0; ib < nx; ib += B) {
    const c = f(min[0] + (ib + B / 2) * cell, min[1] + (jb + B / 2) * cell, min[2] + (kb + B / 2) * cell);
    if (Math.abs(c) > reach) {
      for (let k = kb; k <= Math.min(kb + B, nz - 1); k++) for (let j = jb; j <= Math.min(jb + B, ny - 1); j++) for (let i = ib; i <= Math.min(ib + B, nx - 1); i++) {
        const o = at(i, j, k);
        if (val[o] === 1e9) val[o] = c;
      }
    }
  }
  for (let kb = 0; kb < nz; kb += B) for (let jb = 0; jb < ny; jb += B) for (let ib = 0; ib < nx; ib += B) {
    const c = f(min[0] + (ib + B / 2) * cell, min[1] + (jb + B / 2) * cell, min[2] + (kb + B / 2) * cell);
    if (Math.abs(c) > reach) continue;
    for (let k = kb; k <= Math.min(kb + B, nz - 1); k++) for (let j = jb; j <= Math.min(jb + B, ny - 1); j++) for (let i = ib; i <= Math.min(ib + B, nx - 1); i++) {
      val[at(i, j, k)] = f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
    }
  }
  const vid = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [], idx: number[] = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let m = 0;
    for (let q = 0; q < 8; q++) { v[q] = val[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]; if (v[q] < 0) m |= 1 << q; }
    if (m === 0 || m === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; n++;
    }
    vid[at(i, j, k)] = pos.length / 3;
    pos.push(min[0] + (i + sx / n) * cell, min[1] + (j + sy / n) * cell, min[2] + (k + sz / n) * cell);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = val[at(i, j, k)] < 0;
    if (s !== val[at(i + 1, j, k)] < 0) quad(vid[at(i, j - 1, k - 1)], vid[at(i, j, k - 1)], vid[at(i, j, k)], vid[at(i, j - 1, k)], !s);
    if (s !== val[at(i, j + 1, k)] < 0) quad(vid[at(i - 1, j, k - 1)], vid[at(i - 1, j, k)], vid[at(i, j, k)], vid[at(i, j, k - 1)], !s);
    if (s !== val[at(i, j, k + 1)] < 0) quad(vid[at(i - 1, j - 1, k)], vid[at(i, j - 1, k)], vid[at(i, j, k)], vid[at(i - 1, j, k)], !s);
  }
  // Gradient of the sampled grid at each vertex: a good enough direction for the projection step.
  const g0 = new Float32Array(pos.length);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const id = vid[at(i, j, k)];
    if (id < 0) continue;
    const s = (a: number, b: number, c: number) => val[at(i + a, j + b, k + c)];
    g0[id * 3] = s(1, 0, 0) + s(1, 1, 0) + s(1, 0, 1) + s(1, 1, 1) - s(0, 0, 0) - s(0, 1, 0) - s(0, 0, 1) - s(0, 1, 1);
    g0[id * 3 + 1] = s(0, 1, 0) + s(1, 1, 0) + s(0, 1, 1) + s(1, 1, 1) - s(0, 0, 0) - s(1, 0, 0) - s(0, 0, 1) - s(1, 0, 1);
    g0[id * 3 + 2] = s(0, 0, 1) + s(1, 0, 1) + s(0, 1, 1) + s(1, 1, 1) - s(0, 0, 0) - s(1, 0, 0) - s(0, 1, 0) - s(1, 1, 0);
  }
  return finish(f, new Float32Array(pos), new Uint32Array(idx), g0, cell);
}

/** Pulls vertices onto the true surface and measures normals and ambient occlusion from the field. */
function finish(f: Field, pos: Float32Array, idx: Uint32Array, g0: Float32Array, cell: number): MeshData {
  const n = pos.length / 3, nor = new Float32Array(pos.length), ao = new Float32Array(n), e = cell * 0.6;
  for (let i = 0; i < n; i++) {
    let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], gx = g0[i * 3], gy = g0[i * 3 + 1], gz = g0[i * 3 + 2];
    let l = Math.hypot(gx, gy, gz) || 1;
    // Newton step along the gradient, kept within half a cell. The grid gradient spans four edges of one cell.
    const d = Math.max(-0.5, Math.min(0.5, f(x, y, z) / Math.max(l / 4, 0.25 * cell))) * cell;
    x -= (gx / l) * d; y -= (gy / l) * d; z -= (gz / l) * d;
    gx = f(x + e, y, z) - f(x - e, y, z); gy = f(x, y + e, z) - f(x, y - e, z); gz = f(x, y, z + e) - f(x, y, z - e);
    l = Math.hypot(gx, gy, gz) || 1;
    gx /= l; gy /= l; gz /= l;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    nor[i * 3] = gx; nor[i * 3 + 1] = gy; nor[i * 3 + 2] = gz;
    let occ = 0, w = 1, sum = 0;
    for (const d of [2.5, 6, 14, 32]) {
      const r = d * cell;
      occ += w * Math.max(0, Math.min(1, 1 - f(x + gx * r, y + gy * r, z + gz * r) / r)); sum += w; w *= 0.8;
    }
    ao[i] = Math.pow(1 - (occ / sum) * 0.92, 1.4);
  }
  return { pos, nor, ao, idx };
}
