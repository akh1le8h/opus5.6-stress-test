// One wind for everything that moves: grass, leaves, laundry and smoke all read the same gusts.
import { cos, dot, float, sin, smoothstep, vec2, type N } from './tsl';
import { noiseLod } from './noisetex';
import { U } from './frame';

/** Gust strength 0..1.4 at a place and time; gusts travel with the wind. */
export const gustAt = (xz: N, t: N): N => {
  const p = xz.div(27).sub(U.windDir.mul(t).mul(0.085));
  const n = noiseLod(p, float(2)).x.mul(0.65).add(noiseLod(p.mul(2.7).add(0.4), float(1)).y.mul(0.35));
  return smoothstep(0.3, 0.72, n).mul(1.05).add(0.3).mul(U.wind);
};

/** Sideways push (xz) on something flexible: steady lean plus sway that never quite repeats. */
export const swayAt = (xz: N, t: N, phase: N, freq: number): N => {
  const g = gustAt(xz, t);
  const a = t.mul(freq).add(phase).sub(dot(xz, U.windDir).mul(0.7));
  const s = sin(a).mul(0.6).add(sin(a.mul(1.73).add(1.3)).mul(0.3));
  const c = cos(a.mul(0.83).add(phase)).mul(0.35);
  return U.windDir.mul(g.mul(s.mul(0.55).add(0.75))).add(vec2(U.windDir.y.negate(), U.windDir.x).mul(g.mul(c)));
};
