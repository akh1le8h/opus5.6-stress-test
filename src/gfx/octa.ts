// Octahedral mapping of directions onto the unit square (y is the pole).
import { float, normalize, vec3, type N } from './tsl';

const flip = (p: N): N => float(1).sub(p.yx.abs()).mul(p.sign().add(p.sign().abs().oneMinus()));
export const octEncode = (n: N): N => {
  const s = n.x.abs().add(n.y.abs()).add(n.z.abs());
  const p = n.xz.div(s);
  return n.y.lessThan(0).select(flip(p), p).mul(0.5).add(0.5);
};
export const octDecode = (q: N): N => {
  const p = q.mul(2).sub(1);
  const y = float(1).sub(p.x.abs()).sub(p.y.abs());
  const xz = y.lessThan(0).select(flip(p), p);
  return normalize(vec3(xz.x, y, xz.y));
};
