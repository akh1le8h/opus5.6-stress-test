// Screen-space reflections: marches a world-space ray against the depth of the opaque scene.
import { abs, Break, float, Fn, If, int, Loop, max, min, pow, smoothstep, textureLoad, vec2, vec4, ivec2, type N } from './tsl';
import type { RT } from './pass';
import { U } from './frame';
import { project, SKY_Z } from './screen';

export interface SsrOptions { steps: number; reach: number }

/**
 * Returns (radiance, weight). `color(uv, worldPos)` supplies the radiance at a hit; it may look the point up in
 * the previous frame.
 */
export function traceReflection(linZ: RT, color: (uv: N, p: N) => N, origin: N, dir: N, rnd: N, o: SsrOptions): N {
  return Fn(() => {
    const out = vec4(0).toVar(), lo = float(0).toVar(), hit = float(-1).toVar();
    const depthAt = (q: N) => textureLoad(linZ.texture, ivec2(q.mul(U.res))).x;
    Loop({ start: int(0), end: int(o.steps), type: 'int', condition: '<', name: 'si' }, ({ si }: N) => {
      const t = pow(float(si).add(rnd).add(0.35).div(o.steps), 2.1).mul(o.reach).toVar();
      const s = project(U.viewProj, vec4(origin.add(dir.mul(t)), 1));
      const q = s.uv.toVar(), w = s.w.toVar();
      If(q.x.lessThan(0).or(q.x.greaterThan(1)).or(q.y.lessThan(0)).or(q.y.greaterThan(1)).or(w.lessThan(0.05)), () => { Break(); });
      const z = depthAt(q).toVar(), d = w.sub(z).toVar();
      If(d.greaterThan(0.004).and(d.lessThan(max(t.sub(lo).mul(2.2), 0.14))).and(z.lessThan(SKY_Z * 0.5)), () => { hit.assign(t); Break(); });
      lo.assign(t);
    });
    If(hit.greaterThan(0), () => {
      const a = lo.toVar(), b = hit.toVar();
      Loop({ start: int(0), end: int(5), type: 'int', condition: '<', name: 'sj' }, () => {
        const m = a.add(b).mul(0.5).toVar();
        const s = project(U.viewProj, vec4(origin.add(dir.mul(m)), 1));
        const inside = s.w.sub(depthAt(s.uv)).greaterThan(0);
        b.assign(inside.select(m, b));
        a.assign(inside.select(a, m));
      });
      const p = origin.add(dir.mul(b)).toVar();
      const q = project(U.viewProj, vec4(p, 1)).uv.toVar();
      const e = min(min(q.x, q.x.oneMinus()), min(q.y, q.y.oneMinus()));
      out.assign(vec4(color(q, p), smoothstep(0, 0.07, e)));
    });
    return out;
  })();
}
void abs; void vec2;
