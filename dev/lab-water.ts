// Shows the wind sea bands: heights on top, lit slopes below.
import * as THREE from 'three/webgpu';
import { Pass } from '../src/gfx/pass';
import { WindSea, PATCH } from '../src/water/fft';
import { Fn, dot, float, normalize, screenUV, select, vec2, vec3, vec4, type N } from '../src/gfx/tsl';
import { U } from '../src/gfx/frame';
import type { LabCtx } from './lab';

export default async function ({ renderer, q }: LabCtx) {
  const s = new WindSea(4.6, new THREE.Vector2(0.92, -0.39), [1, 1, 1]);
  U.time.value = Number(q.get('t') ?? 3);
  const t0 = performance.now();
  s.update(renderer);
  const ms = performance.now() - t0;
  const show = Fn(() => {
    const p = screenUV.mul(vec2(3, 2)).toVar(), c = p.floor().toVar(), f = p.fract();
    const o = vec3(0).toVar();
    for (let b = 0; b < 3; b++) {
      const xz = f.mul(PATCH[b] * 1.5);
      const h = s.disp(b, xz, float(0)).y.mul([1.2, 8, 40][b]).add(0.5);
      const g = s.slopeLod(b, xz, float(0));
      const n = normalize(vec3(g.x.negate(), 1, g.y.negate()));
      const l = dot(n, normalize(vec3(-0.8, 0.45, 0.2))).max(0);
      o.assign(select(c.x.equal(b), select(c.y.lessThan(0.5), vec3(h), vec3(l)), o));
    }
    return vec4(o, 1);
  })();
  new Pass('show', show).render(renderer, null);
  // Compare a few texels with a direct sum over the spectrum.
  const d = (s as unknown as { h0: THREE.DataTexture }).h0.image.data as Float32Array;
  const t = U.time.value as number, errs: string[] = [];
  for (const b of [0, 1, 2]) for (const [x, z] of [[0, 0], [17, 40], [200, 133]]) {
    let h = 0, dhdx = 0;
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
      const o = (j * 768 + b * 256 + i) * 4;
      if (!d[o] && !d[o + 1] && !d[o + 2] && !d[o + 3]) continue;
      const nx = i < 128 ? i : i - 256, nz = j < 128 ? j : j - 256, dk = (2 * Math.PI) / PATCH[b], kx = nx * dk, kz = nz * dk, k = Math.hypot(kx, kz);
      const w = Math.sqrt(9.81 * k * (1 + (k / 370) ** 2)), c = Math.cos(w * t), sn = Math.sin(w * t);
      const re = d[o] * c + d[o + 1] * sn + d[o + 2] * c - d[o + 3] * sn, im = d[o + 1] * c - d[o] * sn + d[o + 3] * c + d[o + 2] * sn;
      const a = (2 * Math.PI * (nx * x + nz * z)) / 256, ca = Math.cos(a), sa = Math.sin(a);
      h += re * ca - im * sa;
      dhdx += -kx * (re * sa + im * ca);
    }
    const half = (v: number) => { const e = (v >> 10) & 31, f = v & 1023, sg = v >> 15 ? -1 : 1; return e === 0 ? sg * f * 2 ** -24 : sg * (1 + f / 1024) * 2 ** (e - 15); };
    const p0 = await renderer.readRenderTargetPixelsAsync(s.out as never, x, z, 1, 1, 0, b) as unknown as Uint16Array;
    const p1 = await renderer.readRenderTargetPixelsAsync(s.out as never, x, z, 1, 1, 1, b) as unknown as Uint16Array;
    errs.push(`b${b}(${x},${z}) h ${half(p0[1]).toFixed(5)} vs ${h.toFixed(5)}  slope ${half(p1[0]).toFixed(4)} vs ${dhdx.toFixed(4)}`);
  }
  return 'fft cpu ' + ms.toFixed(1) + ' ms\n' + errs.join('\n');
}
