// A small tiling texture of independent noises, for breaking up anything that would look uniform.
import * as THREE from 'three/webgpu';
import { float, Fn, int, texture, uv, vec2, vec4, type N } from './tsl';
import { fbm2, ridged2, vnoise2 } from './noise';
import { makeRT, Pass, type Renderer } from './pass';

const rt = makeRT(512, 512, { type: THREE.UnsignedByteType, mips: true, wrap: 'repeat', anisotropy: 4, name: 'noise' });

export function bakeNoise(r: Renderer) {
  const p = new Pass('noise', Fn(() => {
    const q = uv();
    const f = (per: number, o: number, s: number) => fbm2(q.mul(per), vec2(per), int(o), float(0.55), float(s)).mul(0.62).add(0.5);
    return vec4(f(4, 6, 1), f(5, 6, 9), ridged2(q.mul(5), vec2(5), int(6), float(0.55), float(17)), vnoise2(q.mul(24), vec2(24), float(5)));
  })());
  p.render(r, rt);
  p.dispose();
}

/** x, y: soft fractal noise around 0.5; z: ridges; w: smooth cells. */
export const noiseTex = (p: N): N => texture(rt.texture, p);
export const noiseLod = (p: N, l: N): N => texture(rt.texture, p).level(l);
