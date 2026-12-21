// Generates (or recalls) the island's data.
import { cached } from '../gen/cache';
import type { Pool } from '../gen/pool';
import type { HeightfieldData } from './heightfield';
import { HRES } from './layout';

export function buildHeight(pool: Pool): Promise<HeightfieldData> {
  return cached('height', 'v1', async () => {
    const n = pool.width * 2, step = Math.ceil(HRES / n);
    const parts = await Promise.all(Array.from({ length: n }, (_, i) =>
      pool.run('heightRows', { from: i * step, to: Math.min(HRES, (i + 1) * step) })));
    const h = new Float32Array(HRES * HRES);
    parts.forEach((p, i) => h.set(p, i * step * HRES));
    return pool.run('heightFinish', { h }, [h.buffer]);
  });
}
