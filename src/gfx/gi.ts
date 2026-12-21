// Screen-space ambient occlusion and one bounce of coloured light, using visibility bitmasks
// (Therrien et al. 2023): the hemisphere over each pixel is cut into slices of 32 sectors, and every
// sample blocks just the sectors its thin slab covers. Filtered over time, then across the surface.
import {
  abs, acos, bitAnd, clamp, cos, countOneBits, cross, dot, exp, float, floor, Fn, If, int, ivec2, length, Loop, max, min, mix, normalize, pow,
  saturate, select, shiftLeft, shiftRight, sign, sin, sqrt, texture, textureLoad, uint, uv, vec2, vec3, vec4, type N,
} from './tsl';
import { makeRT, Pass, PingPong, type Renderer, type RT } from './pass';
import { U } from './frame';
import { isSky, project, viewRay } from './screen';
import { ign } from './noise';

export class ScreenGI {
  private readonly raw = makeRT(2, 2, { name: 'gi.raw' });
  private readonly acc = PingPong.make(2, 2, { name: 'gi.acc' });
  private readonly blurA = makeRT(2, 2, { name: 'gi.blurA' });
  private readonly blurB = makeRT(2, 2, { name: 'gi.blurB' });
  private readonly hist: N;
  private readonly cur: N;
  private readonly pRaw: Pass;
  private readonly pAcc: Pass;
  private readonly pX: Pass;
  private readonly pY: Pass;

  constructor(linZ: RT, gbuffer: RT, previous: N, opt: { slices: number; steps: number }) {
    this.hist = texture(this.acc.read.texture);
    this.cur = texture(this.acc.write.texture);
    const Z = (p: N): N => textureLoad(linZ.texture, p).x;

    this.pRaw = new Pass('gi', Fn(() => {
      const q = uv().toVar(), p = ivec2(q.mul(U.res)).toVar(), z = Z(p).toVar();
      const out = vec4(0, 0, 0, 1).toVar();
      If(isSky(z).not(), () => {
        const n = normalize(textureLoad(gbuffer.textures[1], p).xyz).toVar();
        const P = U.camPos.add(viewRay(q).mul(z)).add(n.mul(z.mul(0.0012).add(0.002))).toVar(), V = normalize(U.camPos.sub(P)).toVar();
        const X = normalize(U.rayX).toVar(), Y = normalize(U.rayY).toVar();
        // World radius grows a little with distance so far slopes still get shading.
        const R = clamp(z.mul(0.11), 0.55, 2.4).toVar();
        const px = clamp(R.div(z.mul(U.tanHalfFov).mul(2)), 0.006, 0.26).toVar();
        const aspect = U.res.y.div(U.res.x);
        const r1 = ign(vec2(p), U.frame.mod(64)).toVar(), r2 = ign(vec2(p).yx.add(47), U.frame.mod(61)).toVar();
        const back = project(U.prevViewProj, vec4(P, 1)).uv.sub(q).toVar();
        const ao = float(0).toVar(), gi = vec3(0).toVar();
        Loop({ start: int(0), end: int(opt.slices), type: 'int', condition: '<', name: 'sl' }, ({ sl }: N) => {
          const phi = float(sl).add(r1).mul(Math.PI / opt.slices), c = cos(phi).toVar(), s = sin(phi).toVar();
          const sd = X.mul(c).add(Y.mul(s)).toVar();
          const od = sd.sub(V.mul(dot(sd, V))), ax = normalize(cross(sd, V));
          const pn = n.sub(ax.mul(dot(n, ax))).toVar(), pl = max(length(pn), 1e-4);
          const gam = sign(dot(od, pn)).mul(acos(clamp(dot(pn, V).div(pl), -1, 1))).toVar();
          const occ = uint(0).toVar();
          for (const side of [1, -1]) {
            Loop({ start: int(0), end: int(opt.steps), type: 'int', condition: '<', name: 'st' }, ({ st }: N) => {
              const t = pow(float(st).add(r2).div(opt.steps), 1.7).mul(px).add(U.invRes.y.mul(1.2));
              const sq = q.add(vec2(c.mul(aspect), s).mul(t.mul(side))).toVar();
              If(sq.x.greaterThan(0).and(sq.x.lessThan(1)).and(sq.y.greaterThan(0)).and(sq.y.lessThan(1)), () => {
                const sp = ivec2(sq.mul(U.res)).toVar(), sz = Z(sp).toVar();
                If(isSky(sz).not(), () => {
                  const d = U.camPos.add(viewRay(sq).mul(sz)).sub(P).toVar(), l = max(length(d), 1e-4).toVar();
                  const df = d.div(l).toVar(), thick = clamp(l.mul(0.4), 0.05, 0.5);
                  const db = normalize(d.sub(V.mul(thick)));
                  const h1 = acos(clamp(dot(df, V), -1, 1)), h2 = acos(clamp(dot(db, V), -1, 1));
                  // Angles run from the surface plane on one side to the other.
                  const a = clamp(h1.mul(side).sub(gam).add(Math.PI / 2).div(Math.PI), 0, 1), b = clamp(h2.mul(side).sub(gam).add(Math.PI / 2).div(Math.PI), 0, 1);
                  const lo = min(a, b).mul(32), n1 = uint(floor(lo)), cnt = uint(max(a, b).mul(32).sub(floor(lo)).add(0.5).clamp(0, 32)).toVar();
                  const bits = select(cnt.greaterThan(uint(0)), shiftLeft(shiftRight(uint(0xffffffff), uint(32).sub(max(cnt, uint(1)))), min(n1, uint(31))), uint(0)).toVar();
                  const fresh = float(countOneBits(bitAnd(bits, occ.bitNot()))).div(32).toVar();
                  const fall = saturate(float(1).sub(l.div(R.mul(1.6)))).toVar();
                  If(fresh.greaterThan(0), () => {
                    const sn = textureLoad(gbuffer.textures[1], sp).xyz;
                    const col = previous.sample(clamp(sq.add(back), 0, 1)).level(0).xyz.min(80);
                    gi.addAssign(col.mul(fresh).mul(saturate(dot(df, n))).mul(saturate(dot(sn, df).negate().mul(1.2).add(0.1))));
                  });
                  If(fall.greaterThan(0.05), () => { occ.assign(occ.bitOr(bits)); });
                });
              });
            });
          }
          ao.addAssign(float(1).sub(float(countOneBits(occ)).div(32)));
        });
        out.assign(vec4(gi.mul(2.1 / opt.slices), ao.div(opt.slices)));
      });
      return out;
    })());

    this.pAcc = new Pass('gi.acc', Fn(() => {
      const q = uv().toVar(), p = ivec2(q.mul(U.res)).toVar(), z = Z(p).toVar();
      const c = textureLoad(this.raw.texture, p).toVar();
      const m1 = c.toVar(), m2 = c.mul(c).toVar(), hi = ivec2(U.res).sub(1);
      for (const [x, y] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, 1], [-1, 1], [1, -1]]) { const s = textureLoad(this.raw.texture, clamp(p.add(ivec2(x, y)), ivec2(0), hi)); m1.addAssign(s); m2.addAssign(s.mul(s)); }
      const mean = m1.div(9), dev = sqrt(max(m2.div(9).sub(mean.mul(mean)), 0));
      const pr = project(U.prevViewProj, vec4(U.camPos.add(viewRay(q).mul(z)), 1));
      const h = this.hist.sample(pr.uv).level(0).toVar();
      const off = pr.uv.x.lessThan(0).or(pr.uv.x.greaterThan(1)).or(pr.uv.y.lessThan(0)).or(pr.uv.y.greaterThan(1));
      const k = clamp(h, mean.sub(dev.mul(1.7)), mean.add(dev.mul(1.7)));
      return mix(k, c, select(off, float(1), float(0.075)));
    })());

    // Joint bilateral blur along one axis at a time.
    const blur = (src: N, x: number, y: number) => Fn(() => {
      const q = uv().toVar(), p = ivec2(q.mul(U.res)).toVar(), z = Z(p).toVar(), n = textureLoad(gbuffer.textures[1], p).xyz.toVar(), hi = ivec2(U.res).sub(1);
      const s = textureLoad(src, p).toVar(), w = float(1).toVar();
      for (const o of [-4, -2, -1, 1, 2, 4]) {
        const sp = clamp(p.add(ivec2(x * o, y * o)), ivec2(0), hi).toVar();
        const k = exp(abs(Z(sp).sub(z)).div(z.mul(0.012).add(0.01)).negate()).mul(pow(saturate(dot(textureLoad(gbuffer.textures[1], sp).xyz, n)), 8)).mul(Math.exp(-(o * o) / 10)).toVar();
        s.addAssign(textureLoad(src, sp).mul(k)); w.addAssign(k);
      }
      return s.div(w);
    })();
    this.pX = new Pass('gi.x', blur(this.cur, 1, 0));
    this.pY = new Pass('gi.y', blur(texture(this.blurA.texture), 0, 1));
  }

  /** (bounce light, visibility) at a pixel. */
  at(p: N): N { return textureLoad(this.blurB.texture, p); }

  setSize(w: number, h: number) { for (const t of [this.raw, this.blurA, this.blurB]) t.setSize(w, h); this.acc.setSize(w, h); }

  render(r: Renderer) {
    this.hist.value = this.acc.read.texture;
    this.pRaw.render(r, this.raw);
    this.pAcc.render(r, this.acc.write);
    this.cur.value = this.acc.write.texture;
    this.pX.render(r, this.blurA);
    this.pY.render(r, this.blurB);
    this.acc.swap();
  }
}

/** Short march towards the light through the depth buffer: shadows between blades, under shells and pebbles. */
export function contactShadow(linZ: RT, steps: number): (q: N, wp: N, n: N, z: N) => N {
  return (_q, wp, n, z) => Fn(() => {
    const o = wp.add(n.mul(z.mul(0.001).add(0.0015))).toVar(), reach = clamp(z.mul(0.055), 0.06, 0.55).toVar();
    const rnd = ign(wp.xz.mul(1319).add(wp.y.mul(733)), U.frame.mod(64)), lit = float(1).toVar();
    Loop({ start: int(0), end: int(steps), type: 'int', condition: '<', name: 'ct' }, ({ ct }: N) => {
      const t = float(ct).add(rnd).div(steps).toVar();
      const s = project(U.viewProj, vec4(o.add(U.lightDir.mul(t.mul(reach))), 1));
      const d = s.w.sub(textureLoad(linZ.texture, ivec2(clamp(s.uv, 0, 0.999).mul(U.res))).x);
      If(d.greaterThan(z.mul(0.0012).add(0.0012)).and(d.lessThan(reach.mul(0.42).add(0.02))), () => { lit.assign(min(lit, t.mul(t).mul(0.75))); });
    });
    return lit;
  })();
}
