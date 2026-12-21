import * as THREE from 'three/webgpu';
import { float, Fn, int, max, saturate, smoothstep, texture, uv, vec2, vec4, type N } from '../gfx/tsl';
import { fbm2, worley2 } from '../gfx/noise';
import { makeRT, Pass, type Renderer } from '../gfx/pass';

/** Froth: how long each spot keeps its foam (x), bubble relief (y), fine speckle (z). */
const rt = makeRT(1024, 1024, { type: THREE.UnsignedByteType, mips: true, wrap: 'repeat', anisotropy: 8, name: 'foam' });
export const foamTex = (p: N): N => texture(rt.texture, p);

export function bakeFoam(r: Renderer) {
  new Pass('foam.bake', Fn(() => {
    const q = uv().toVar();
    const f = (per: number, o: number, s: number): N => fbm2(q.mul(per), vec2(per), int(o), float(0.55), float(s));
    const w = vec2(f(5, 5, 1), f(5, 5, 2)).mul(0.045).add(vec2(f(17, 3, 3), f(17, 3, 4)).mul(0.012)).toVar();
    const cells = (per: number, s: number): N => worley2(q.add(w).mul(per), vec2(per), float(1), float(s));
    const a = cells(9, 1).toVar(), b = cells(21, 2).toVar(), c = cells(52, 3).toVar(), d = cells(120, 4).toVar();
    // Films of water open up between the strands, large ones first.
    const strand = (e: N, t: number) => smoothstep(t, 0.0, e.w);
    const lace = max(max(strand(a, 0.34), strand(b, 0.4).mul(0.82)), max(strand(c, 0.45).mul(0.6), strand(d, 0.5).mul(0.4))).toVar();
    const keep = lace.mul(0.72).add(f(4, 5, 7).mul(0.5).add(0.5).mul(0.34)).sub(0.03);
    const relief = strand(b, 0.3).mul(0.5).add(strand(c, 0.4).mul(0.35)).add(d.x.oneMinus().mul(0.3));
    return vec4(saturate(keep), saturate(relief), d.z.mul(0.5).add(c.z.mul(0.5)), 1);
  })()).render(r, rt);
}
