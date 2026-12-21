// Sampling of the baked materials without visible repetition.
import { cross, dFdx, dFdy, float, floor, fract, int, mix, normalize, sin, smoothstep, texture, vec2, vec3, vec4, type N } from '../gfx/tsl';
import { noiseLod } from '../gfx/noisetex';
import { TILE, type LayerName, type Materials } from './materials';

export interface Sampled {
  /** Albedo (linear) and height. */
  albedo: N; h: N;
  /** Tangent-plane slope of the surface, roughness, occlusion. */
  slope: N; rough: N; ao: N;
}

export class Surfaces {
  constructor(readonly mats: Materials) {}

  /** Texture coordinates of a layer for a planar position in metres. */
  uv(layer: LayerName, p: N, scale = 1): N {
    return p.div(TILE[layer].size * scale);
  }

  /**
   * Two differently offset copies of the tile, swapped along a slow noise. The seam follows the
   * material's own brightness, so stones and leaves are not cut in half.
   */
  sample(layer: LayerName, p: N, grad: { dx: N; dy: N } | { lod: N }, scale: number | N = 1): Sampled {
    const id = int(this.mats.layer(layer));
    const s = typeof scale === 'number' ? TILE[layer].size * scale : scale.mul(TILE[layer].size);
    const q = p.div(s).toVar();
    const k = noiseLod(q.mul(0.171), float(0)).x.sub(0.2).mul(1.65).mul(7).toVar();
    const i = floor(k), f = fract(k);
    const oa = sin(vec2(3.1, 7.7).mul(i)).mul(3.7), ob = sin(vec2(3.1, 7.7).mul(i.add(1))).mul(3.7);
    const fetch = (t: N, o: N): N => {
      const n = texture(t, q.add(o)).depth(id);
      return 'lod' in grad ? n.level(grad.lod) : n.grad(grad.dx.div(s), grad.dy.div(s));
    };
    const a1 = fetch(this.mats.albedoH, oa).toVar(), a2 = fetch(this.mats.albedoH, ob).toVar();
    const d = a1.sub(a2);
    const w = smoothstep(0.25, 0.75, f.sub(d.x.add(d.y).add(d.w).mul(0.16))).toVar();
    const a = mix(a1, a2, w).toVar();
    if ('lod' in grad) return { albedo: a.xyz.mul(a.xyz), h: a.w, slope: vec2(0), rough: float(1), ao: float(1) };
    const n = mix(fetch(this.mats.nra, oa), fetch(this.mats.nra, ob), w).toVar();
    const t = n.xy.mul(2).sub(1);
    const nz = float(1).sub(t.dot(t)).max(0.05).sqrt();
    return { albedo: a.xyz.mul(a.xyz), h: a.w, slope: t.div(nz), rough: n.z, ao: n.w };
  }

  static gradients(p: N) {
    return { dx: dFdx(p).toVar(), dy: dFdy(p).toVar() };
  }
}

/** Adds height-map slopes to a surface defined by its normal, for ground that is mostly level. */
export const addSlope = (n: N, slope: N): N => normalize(vec3(n.x.div(n.y).add(slope.x), 1, n.z.div(n.y).add(slope.y)));
void cross; void vec4;
