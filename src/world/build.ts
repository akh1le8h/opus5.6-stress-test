// Generates (or recalls) the cove's data.
import { cached } from '../gen/cache';
import type { Pool } from '../gen/pool';
import { MRES, type HeightfieldData } from './heightfield';
import { FRES, HRES } from './layout';

const slices = (rows: number, n: number) => {
  const s = Math.ceil(rows / n);
  return Array.from({ length: Math.ceil(rows / s) }, (_, i) => ({ from: i * s, to: Math.min(rows, (i + 1) * s) }));
};

export function buildHeight(pool: Pool): Promise<HeightfieldData> {
  return cached('height', 'v1', async () => {
    const n = pool.width * 2;
    const h = new Float32Array(HRES * HRES), far = new Float32Array(FRES * FRES);
    const maskA = new Uint8Array(MRES * MRES * 4), maskB = new Uint8Array(MRES * MRES * 4);
    await Promise.all([
      ...slices(HRES, n).map(async (s) => h.set(await pool.run('heightRows', s), s.from * HRES)),
      ...slices(FRES, n).map(async (s) => far.set(await pool.run('farRows', s), s.from * FRES)),
      ...slices(MRES, n).map(async (s) => {
        const m = await pool.run('maskRows', s);
        maskA.set(m.a, s.from * MRES * 4);
        maskB.set(m.b, s.from * MRES * 4);
      }),
    ]);
    return { h, far, maskA, maskB };
  });
}
