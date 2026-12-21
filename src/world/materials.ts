// Procedural PBR texture sets, baked on the GPU at load time.
//
// Every material first builds a tileable height field with masks, then normal, occlusion, roughness
// and colour are derived from that one height field, so they always agree with each other.
//   array 0  sqrt(albedo) rgb, height a
//   array 1  normal xy, roughness, occlusion
import * as THREE from 'three/webgpu';
import {
  abs, atan, clamp, cos, dot, exp, float, floor, Fn, fract, If, int, ivec2, length, Loop, max, min, mix, mod, normalize, pow,
  saturate, select, sin, smoothstep, sqrt, step, texture, textureLoad, uniform, uv, vec2, vec3, vec4, type N,
} from '../gfx/tsl';
import { makeRT, Pass, type Renderer, type RT } from '../gfx/pass';
import { fbm2, gnoise2, hash22, hash33, ridged2, vnoise2, worley2 } from '../gfx/noise';

export const LAYERS = ['sand', 'turf', 'litter', 'soil', 'pebble', 'rock', 'moss', 'stone', 'oak', 'birch', 'seabed', 'plank'] as const;
export type LayerName = (typeof LAYERS)[number];

/** Tile edge and full height range, in metres. */
export const TILE: Record<LayerName, { size: number; amp: number }> = {
  sand: { size: 2.4, amp: 0.018 }, turf: { size: 2.2, amp: 0.05 }, litter: { size: 2.4, amp: 0.05 }, soil: { size: 2.6, amp: 0.03 },
  pebble: { size: 2.8, amp: 0.085 }, rock: { size: 4.5, amp: 0.2 }, moss: { size: 1.3, amp: 0.035 }, stone: { size: 2.2, amp: 0.035 },
  oak: { size: 1.4, amp: 0.05 }, birch: { size: 1.1, amp: 0.008 }, seabed: { size: 2.6, amp: 0.035 }, plank: { size: 1.6, amp: 0.008 },
};

/** Height-pass result: height 0..1, plus free channels the colour pass understands. */
interface HeightOut { h: N; a?: N; b?: N; c?: N; id?: N; x?: N; y?: N; d?: N }
interface ColorIn { q: N; h: N; id: N; x: N; y: N; a: N; b: N; c: N; d: N; ao: N; slope: N; curve: N }
interface Recipe { height: (q: N) => HeightOut; color: (i: ColorIn) => { albedo: N; rough: N } }

const F = (p: N, per: number | [number, number], oct = 5, gain = 0.5, seed = 0): N =>
  fbm2(p.mul(vec2(...(Array.isArray(per) ? per : [per, per]))), vec2(...(Array.isArray(per) ? per : [per, per])), int(oct), float(gain), float(seed));
const R = (p: N, per: number, oct = 5, gain = 0.5, seed = 0): N => ridged2(p.mul(per), vec2(per), int(oct), float(gain), float(seed));
const W = (p: N, per: number | [number, number], jit = 1, seed = 0): N =>
  worley2(p.mul(vec2(...(Array.isArray(per) ? per : [per, per]))), vec2(...(Array.isArray(per) ? per : [per, per])), float(jit), float(seed));
const G = (p: N, per: number, seed = 0): N => gnoise2(p.mul(per), vec2(per), float(seed));
/** Per-texel grain. */
const grain = (p: N, per: number, seed = 0): N => vnoise2(p.mul(per), vec2(per), float(seed));

interface Hit { best: N; id: N; q: N; aux: N }

/**
 * Drops `layers` generations of objects on a jittered grid, each lying on top of what is already there.
 * `shape` gets local coordinates (unit = object size), and returns coverage and height above its resting level.
 */
function scatter(
  p: N, cells: number, layers: number, seed: number, size: [number, number], hit: Hit,
  shape: (q: N, r: N, r2: N) => { inside: N; h: N; aux?: N }, rest: (r: N, under: N) => N,
) {
  const g = p.mul(cells).toVar(), ci = floor(g).toVar(), cf = fract(g).toVar();
  Loop({ start: int(0), end: int(layers), type: 'int', condition: '<', name: 'ly' }, ({ ly }: N) => {
    Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'gy' }, ({ gy }: N) => {
      Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'gx' }, ({ gx }: N) => {
        const o = vec2(float(gx), float(gy)).toVar();
        const c = mod(ci.add(o), cells).toVar();
        const r = hash33(vec3(c, float(ly).mul(13).add(seed))).toVar();
        const r2 = hash33(vec3(c.add(61), float(ly).mul(13).add(seed + 5))).toVar();
        const s = mix(float(size[0]), float(size[1]), r2.x);
        const d = cf.sub(o).sub(r.xy).toVar();
        const a = r.z.mul(6.2831853);
        const ca = cos(a).toVar(), sa = sin(a).toVar();
        const q = vec2(d.x.mul(ca).add(d.y.mul(sa)), d.y.mul(ca).sub(d.x.mul(sa))).div(s).toVar();
        If(dot(q, q).lessThan(1.3), () => {
          const t = shape(q, r, r2);
          const top = rest(r2.y, hit.best).add(t.h).toVar();
          If(t.inside.greaterThan(0).and(top.greaterThan(hit.best)), () => {
            hit.best.assign(top);
            hit.id.assign(fract(r2.z.mul(7.13).add(r.x)).mul(0.98).add(0.01));
            hit.q.assign(q);
            hit.aux.assign(t.aux ?? float(1));
          });
        });
      });
    });
  });
}
const newHit = (base: N): Hit => ({ best: float(base).toVar(), id: float(0).toVar(), q: vec2(0).toVar(), aux: float(0).toVar() });

/** Leaf outline: 0 outside, else distance-like value growing to 1 on the midrib. x runs along the leaf. */
const leafShape = (q: N, r2: N): { inside: N; mid: N; along: N } => {
  const t = q.x.mul(0.5).add(0.5).toVar();
  const w = pow(max(t, 0), 0.62).mul(pow(max(float(1).sub(t), 0), 0.95)).mul(mix(float(1.0), float(1.5), r2.z)).mul(0.86).toVar();
  // Slight sideways bow so no two leaves are mirror-symmetric.
  const y = q.y.add(sin(t.mul(3)).mul(r2.x.sub(0.5)).mul(0.22)).toVar();
  const lobes = sin(t.mul(30).add(r2.x.mul(5))).mul(0.045).mul(step(0.5, fract(r2.y.mul(5))));
  const e = w.add(lobes).sub(abs(y)).toVar();
  return { inside: e.mul(step(0.01, t)).mul(step(t, 0.995)), mid: saturate(e.div(max(w, 0.05))), along: t };
};

const recipes: Record<LayerName, Recipe> = {
  // ------------------------------------------------------------------------------------------
  sand: {
    height: (q) => {
      const w = F(q, 3, 4, 0.5, 1).mul(0.12).add(F(q, 9, 3, 0.5, 2).mul(0.025));
      const ph = q.y.mul(21).add(q.x.mul(3)).add(w.mul(14)).toVar();
      const s = sin(ph.mul(6.2831853)).mul(0.5).add(0.5);
      const ripple = pow(s, 1.5).mul(smoothstep(-0.25, 0.45, F(q, 4, 3, 0.5, 7)));
      const pits = float(0).toVar();
      const w1 = W(q, 7, 1, 3), w2 = W(q, 13, 1, 8);
      // Old, slumped footprints and dimples.
      pits.addAssign(smoothstep(0.42, 0.05, w1.x).mul(step(0.45, w1.z)).mul(0.8));
      pits.addAssign(smoothstep(0.36, 0.05, w2.x).mul(step(0.55, w2.z)).mul(0.35));
      const fine = F(q, 48, 4, 0.6, 5).mul(0.05).add(grain(q, 900, 3).sub(0.5).mul(0.075)).add(grain(q, 420, 4).sub(0.5).mul(0.05));
      const h = float(0.5).add(F(q, 5, 4, 0.5, 6).mul(0.2)).add(ripple.mul(0.15)).sub(pits.mul(0.26)).add(fine).toVar();
      // Shell fragments and tiny stones.
      const hit = newHit(float(-1));
      scatter(q, 26, 1, 40, [0.05, 0.16], hit, (p, r, r2) => {
        const l = length(p.mul(vec2(1, mix(1.1, 2.0, r.x))));
        return { inside: float(0.8).sub(l).mul(step(0.72, r2.y)), h: sqrt(max(float(0.66).sub(l.mul(l)), 0)).mul(0.1).add(0.01) };
      }, () => h);
      const shell = step(-0.5, hit.best).toVar();
      return { h: max(h, hit.best), a: shell, id: hit.id, b: ripple, c: pits };
    },
    color: ({ q, id, a, b, c, h }) => {
      const tone = F(q, 4, 4, 0.55, 12);
      const base = mix(vec3(0.585, 0.52, 0.405), vec3(0.705, 0.655, 0.55), tone.mul(0.5).add(0.5).add(b.mul(0.18)).sub(c.mul(0.2)));
      const g1 = grain(q, 1000, 21), g2 = grain(q, 700, 22), g3 = grain(q, 520, 23);
      const speck = base.mul(g1.mul(0.42).add(0.8)).toVar();
      speck.assign(mix(speck, vec3(0.13, 0.1, 0.075), smoothstep(0.86, 0.93, g2).mul(0.75)));
      speck.assign(mix(speck, vec3(0.62, 0.38, 0.22), smoothstep(0.88, 0.94, g3).mul(0.5)));
      speck.assign(mix(speck, vec3(0.86, 0.82, 0.75), smoothstep(0.12, 0.06, g3).mul(0.6)));
      const shell = mix(vec3(0.74, 0.67, 0.58), mix(vec3(0.52, 0.36, 0.29), vec3(0.22, 0.2, 0.19), step(0.6, fract(id.mul(9)))), step(0.45, id));
      void h;
      return { albedo: mix(speck, shell, a), rough: mix(float(0.95), float(0.55), a) };
    },
  },
  // ------------------------------------------------------------------------------------------
  turf: {
    height: (q) => {
      const soil = F(q, 9, 5, 0.55, 1).mul(0.12).add(0.14);
      const hit = newHit(soil);
      const clump = F(q, 5, 3, 0.5, 9).mul(0.5).add(0.5).toVar();
      // Trodden blades and stems lying across each other.
      scatter(q, 27, 11, 100, [0.7, 1.1], hit, (p, r, r2) => {
        const y = p.y.add(p.x.mul(p.x).sub(0.3).mul(r.x.sub(0.5)).mul(0.42));
        const w = float(0.03).mul(float(1).sub(p.x.mul(p.x).mul(0.8))).mul(mix(0.6, 1.3, r2.y));
        const e = w.sub(abs(y));
        return { inside: e, h: e.div(max(w, 0.001)).mul(0.05).add(p.x.mul(0.08)), aux: p.x.mul(0.5).add(0.5) };
      }, (r) => r.mul(0.55).add(0.16).mul(clump.mul(0.5).add(0.6)));
      return { h: hit.best, id: hit.id, a: hit.aux, b: clump, x: hit.q.x };
    },
    color: ({ q, id, a, h, b }) => {
      const soil = mix(vec3(0.05, 0.034, 0.02), vec3(0.1, 0.072, 0.044), F(q, 24, 4, 0.6, 3).mul(0.5).add(0.5));
      const t = fract(id.mul(5.7));
      const green = mix(vec3(0.045, 0.075, 0.016), vec3(0.115, 0.15, 0.035), fract(id.mul(3.1)));
      const straw = mix(vec3(0.24, 0.185, 0.09), vec3(0.34, 0.275, 0.15), fract(id.mul(11.3)));
      const blade = mix(green, straw, step(0.66, t)).mul(mix(0.55, 1.12, a)).mul(mix(0.75, 1.1, b));
      return { albedo: mix(soil, blade, step(0.001, id)).mul(smoothstep(0.02, 0.5, h).mul(0.45).add(0.6)), rough: float(0.92) };
    },
  },
  // ------------------------------------------------------------------------------------------
  litter: {
    height: (q) => {
      const soil = F(q, 7, 6, 0.55, 1).mul(0.14).add(0.16).toVar();
      const hit = newHit(soil);
      const heap = F(q, 4, 3, 0.5, 5).mul(0.5).add(0.5).toVar();
      const kind = float(0).toVar();
      // Rotted fragments, then twigs, then last autumn's leaves.
      scatter(q, 64, 2, 200, [0.4, 0.8], hit, (p, r, r2) => {
        const e = float(0.55).add(r.x.mul(0.3)).sub(length(p.mul(vec2(1, mix(1.2, 2.4, r2.z)))));
        return { inside: e, h: saturate(e.mul(5)).mul(0.03), aux: float(0.2) };
      }, (r, u) => u.mul(0.7).add(r.mul(0.05)).add(0.03));
      scatter(q, 5, 2, 260, [0.6, 1.0], hit, (p, r, r2) => {
        const y = p.y.add(sin(p.x.mul(3).add(r.x.mul(6))).mul(0.07)).add(sin(p.x.mul(11)).mul(0.012));
        const w = mix(float(0.006), float(0.017), r2.y).mul(float(1.1).sub(p.x.mul(0.35)));
        const e = w.sub(abs(y)).mul(step(abs(p.x), 0.96));
        return { inside: e, h: sqrt(max(float(1).sub(y.div(w).mul(y.div(w))), 0)).mul(w).mul(5), aux: float(0.6) };
      }, (r, u) => u.mul(0.4).add(r.mul(0.2)).add(0.1));
      scatter(q, 27, 6, 300, [0.42, 0.78], hit, (p, r, r2) => {
        const l = leafShape(p, r2);
        // Dry leaves curl: edges and tip lift, veins stay raised.
        const curl = l.mid.oneMinus().pow(2).mul(mix(0.02, 0.15, r2.x)).add(l.along.sub(0.5).mul(r.y.sub(0.5)).mul(0.22));
        const vein = smoothstep(0.07, 0.0, abs(l.mid.oneMinus())).mul(0.012);
        return { inside: l.inside, h: curl.add(vein).add(0.03), aux: float(1).add(l.mid) };
      }, (r, u) => u.mul(0.35).add(r.mul(0.42).mul(heap.mul(0.6).add(0.45))).add(0.04));
      kind.assign(hit.aux);
      return { h: hit.best, id: hit.id, a: kind, x: hit.q.x, y: hit.q.y, b: heap };
    },
    color: ({ q, id, a, x, y, h, b }) => {
      const soil = mix(vec3(0.028, 0.019, 0.012), vec3(0.075, 0.052, 0.032), F(q, 20, 5, 0.6, 3).mul(0.5).add(0.5));
      const f1 = fract(id.mul(6.1)).toVar(), f2 = fract(id.mul(17.3)).toVar(), f3 = fract(id.mul(29.7)).toVar();
      const warm = mix(vec3(0.135, 0.072, 0.03), vec3(0.3, 0.17, 0.075), f1);
      const pale = mix(vec3(0.3, 0.225, 0.13), vec3(0.2, 0.15, 0.09), f1);
      const old = mix(vec3(0.06, 0.04, 0.026), vec3(0.11, 0.07, 0.04), f1);
      const leaf = mix(mix(warm, pale, step(0.62, f2)), old, step(0.72, f3)).toVar();
      leaf.assign(mix(leaf, vec3(0.13, 0.14, 0.035), step(0.955, f2)));
      // Midrib, side veins, blotches of rot.
      const mid = a.sub(1);
      const t = x.mul(0.5).add(0.5);
      const side = smoothstep(0.25, 0.0, abs(fract(t.mul(9).add(abs(y).mul(4))).sub(0.5))).mul(0.16);
      leaf.mulAssign(float(0.88).add(smoothstep(0.9, 1.0, mid).mul(0.4)).add(side.mul(0.5)));
      leaf.mulAssign(float(0.7).add(smoothstep(-0.35, 0.3, F(q, 40, 4, 0.6, 31)).mul(0.42)));
      const twig = mix(vec3(0.105, 0.08, 0.056), vec3(0.2, 0.17, 0.135), f1);
      const c = select(a.greaterThan(0.95), leaf, select(a.greaterThan(0.5), twig, select(a.greaterThan(0.1), old.mul(0.9), soil))).toVar();
      c.mulAssign(smoothstep(0.05, 0.62, h).mul(0.55).add(0.5));
      void b;
      return { albedo: c, rough: select(a.greaterThan(0.95), mix(float(0.62), float(0.85), f3), float(0.95)) };
    },
  },
  // ------------------------------------------------------------------------------------------
  soil: {
    height: (q) => {
      const base = F(q, 4, 6, 0.52, 1).mul(0.24).add(0.36);
      const cr = W(q.add(vec2(F(q, 6, 4, 0.5, 2), F(q, 6, 4, 0.5, 3)).mul(0.035)), 9, 1, 4);
      const crack = smoothstep(0.05, 0.0, cr.w).mul(smoothstep(0.05, 0.5, F(q, 3, 3, 0.5, 6))).mul(0.07);
      const h = base.sub(crack).add(grain(q, 500, 1).sub(0.5).mul(0.03)).add(F(q, 60, 3, 0.6, 7).mul(0.05)).toVar();
      const hit = newHit(h);
      const drift = float(0.86).sub(smoothstep(-0.1, 0.5, F(q, 3, 4, 0.55, 15)).mul(0.62)).toVar();
      scatter(q, 34, 2, 400, [0.12, 0.5], hit, (p, r, r2) => {
        const l = length(p.mul(vec2(1, mix(1.05, 1.7, r.x)))).add(sin(atan(p.y, p.x).mul(3).add(r.y.mul(6))).mul(0.06));
        return { inside: float(0.72).sub(l).mul(step(drift, r2.z)), h: sqrt(max(float(0.55).sub(l.mul(l)), 0)).mul(0.2) };
      }, () => h.sub(0.05));
      return { h: hit.best, id: hit.id, a: step(0.001, hit.id), b: crack };
    },
    color: ({ q, id, a, b, h }) => {
      const m = F(q, 5, 5, 0.55, 11).mul(0.5).add(0.5);
      const s = mix(vec3(0.125, 0.085, 0.052), vec3(0.235, 0.175, 0.115), m.add(h.sub(0.4).mul(0.6))).mul(grain(q, 640, 5).mul(0.35).add(0.83));
      const st = mix(vec3(0.2, 0.18, 0.155), mix(vec3(0.34, 0.3, 0.25), vec3(0.16, 0.12, 0.1), step(0.5, fract(id.mul(7)))), fract(id.mul(3.7)));
      return { albedo: mix(s, st, a).mul(float(1).sub(b.mul(3.4))), rough: mix(float(0.95), float(0.78), a) };
    },
  },
  // ------------------------------------------------------------------------------------------
  pebble: {
    height: (q) => {
      const base = F(q, 8, 5, 0.55, 1).mul(0.06).add(0.08).add(grain(q, 420, 2).mul(0.02)).toVar();
      const hit = newHit(base);
      const stone = (flat: [number, number], lift: number) => (p: N, r: N, r2: N) => {
        // Water-worn: rounded, a little egg-shaped, no two outlines alike.
        const an = atan(p.y, p.x);
        const l = length(p.mul(vec2(1, mix(float(flat[0]), float(flat[1]), r.x)))).mul(float(1).add(sin(an.mul(2).add(r.y.mul(6))).mul(0.07)).add(sin(an.mul(3).add(r2.z.mul(6))).mul(0.05)));
        const t = saturate(l.div(0.8));
        return { inside: float(0.8).sub(l), h: pow(max(float(1).sub(t.mul(t).mul(t)), 0), 0.6).mul(lift).mul(mix(0.7, 1.2, r2.x)) };
      };
      scatter(q, 84, 2, 500, [0.4, 0.72], hit, stone([1.05, 1.5], 0.05), (r, u) => u.mul(0.5).add(r.mul(0.05)).add(0.05));
      scatter(q, 34, 1, 540, [0.42, 0.84], hit, stone([1.05, 1.6], 0.12), (r) => r.mul(0.05).add(0.12));
      scatter(q, 31, 1, 552, [0.42, 0.8], hit, stone([1.05, 1.6], 0.13), (r) => r.mul(0.05).add(0.24));
      scatter(q, 13, 1, 580, [0.3, 0.82], hit, stone([1.1, 1.5], 0.26), (r) => r.mul(0.06).add(0.2));
      scatter(q, 9, 1, 592, [0.2, 0.72], hit, (p, rr, r2) => { const t = stone([1.1, 1.6], 0.34)(p, rr, r2); return { inside: t.inside.mul(step(0.45, r2.z)), h: t.h }; }, (r) => r.mul(0.06).add(0.42));
      return { h: hit.best, id: hit.id, x: hit.q.x, y: hit.q.y, a: step(0.001, hit.id) };
    },
    color: ({ q, id, a, x, y, h }) => {
      const f1 = fract(id.mul(5.3)).toVar(), f2 = fract(id.mul(13.9)).toVar(), f3 = fract(id.mul(31.1)).toVar();
      const c = mix(vec3(0.17, 0.165, 0.155), vec3(0.34, 0.315, 0.275), f1).toVar();
      c.assign(mix(c, mix(vec3(0.27, 0.215, 0.165), vec3(0.19, 0.145, 0.115), f1), step(0.68, f2)));
      c.assign(mix(c, vec3(0.5, 0.475, 0.43), step(0.93, f2)));
      c.assign(mix(c, vec3(0.085, 0.085, 0.09), step(0.86, f3)));
      // Quartz veins through some stones, mottling in all.
      const vein = smoothstep(0.05, 0.015, abs(y.add(x.mul(f1.sub(0.5))).add(F(q, 30, 3, 0.5, 5).mul(0.08)).sub(f3.mul(0.4).sub(0.2)))).mul(step(0.86, f1));
      c.assign(mix(c, vec3(0.44, 0.42, 0.385), vein.mul(0.7)));
      c.mulAssign(F(q, 70, 4, 0.65, 7).mul(0.3).add(1).mul(grain(q, 900, 3).mul(0.25).add(0.88)));
      const sand = vec3(0.2, 0.165, 0.12).mul(grain(q, 800, 9).mul(0.7).add(0.65));
      return { albedo: mix(sand, c, a).mul(smoothstep(0.02, 0.3, h).mul(0.4).add(0.62)), rough: mix(float(0.92), mix(float(0.5), float(0.75), f3), a) };
    },
  },
  // ------------------------------------------------------------------------------------------
  rock: {
    height: (q) => {
      const wx = F(q, 4, 5, 0.5, 1).toVar(), wy = F(q, 4, 5, 0.5, 2).toVar();
      const p = q.add(vec2(wx, wy).mul(0.055)).toVar();
      // Broad planes with stepped breaks (sheeting joints), then fracture lines, then weathering pits.
      const n = F(p, 3, 5, 0.5, 3).mul(0.5).add(0.5).toVar();
      const t = n.mul(5.5), tf = fract(t);
      const steps = floor(t).add(smoothstep(0.62, 0.98, tf)).div(5.5);
      const p2 = q.add(vec2(wx, wy).mul(0.018)).toVar();
      const c1 = W(p2, [3, 5], 0.62, 5), c2 = W(p2.add(vec2(wy, wx).mul(0.012)), [11, 8], 0.75, 6);
      const fac = c1.z.sub(0.5).mul(0.2).add(c2.z.sub(0.5).mul(0.11));
      const crack = smoothstep(0.022, 0.0, c1.w).mul(0.15).mul(smoothstep(-0.05, 0.4, F(q, 5, 4, 0.55, 21))).add(smoothstep(0.03, 0.0, c2.w).mul(0.055).mul(smoothstep(0.05, 0.45, F(q, 7, 4, 0.55, 22))));
      const rough = R(p, 7, 7, 0.58, 8).sub(0.5).mul(0.27).add(F(p, 34, 5, 0.6, 9).mul(0.1)).add(grain(q, 620, 5).sub(0.5).mul(0.02));
      const pw = W(q, 60, 1, 11);
      const pits = smoothstep(0.34, 0.1, pw.x).mul(step(0.6, pw.z)).mul(0.035);
      const h = steps.mul(0.5).add(0.2).add(fac).add(rough).sub(crack).sub(pits);
      return { h: clamp(h, 0, 1), a: crack, b: n, c: c1.z, d: c2.z };
    },
    color: ({ q, h, a, b, c, curve, ao }) => {
      // Granite: feldspar, quartz and mica crystals a few millimetres across, under a weathered skin.
      const x1 = W(q, 420, 1, 31), x2 = W(q, 260, 1, 32);
      const tone = F(q, 3, 5, 0.55, 33).mul(0.5).add(0.5);
      const m = mix(vec3(0.225, 0.2, 0.168), vec3(0.335, 0.29, 0.228), tone.add(c.sub(0.5).mul(0.5))).toVar();
      const cr = mix(mix(vec3(0.4, 0.355, 0.295), vec3(0.3, 0.29, 0.275), step(0.5, x1.z)), vec3(0.07, 0.066, 0.062), step(0.84, x1.z));
      m.assign(mix(m, cr, float(0.36).mul(smoothstep(-0.2, 0.3, F(q, 12, 4, 0.5, 34)).mul(0.6).add(0.4))));
      m.assign(mix(m, vec3(0.4, 0.27, 0.19), step(0.9, x2.z).mul(0.35)));
      // Iron staining bleeding from joints.
      m.assign(mix(m, vec3(0.255, 0.15, 0.075), smoothstep(0.1, 0.55, F(q, 5, 5, 0.6, 35)).mul(0.42)));
      // Dark biological crust in damp hollows; bare, paler rock on worn edges.
      m.mulAssign(mix(float(0.55), float(1), smoothstep(0.25, 0.85, ao)));
      m.mulAssign(float(1).add(clamp(curve, -0.5, 0.8).mul(0.38)));
      m.mulAssign(float(1).sub(saturate(a.mul(4)).mul(0.4)));
      // Lichen: crusty, sharply bounded rosettes in three species.
      const l1 = F(q, 13, 5, 0.62, 41).add(F(q, 4, 3, 0.5, 42).mul(0.8)), l2 = F(q, 19, 5, 0.6, 43).add(F(q, 5, 3, 0.5, 44).mul(0.9)), l3 = F(q, 26, 5, 0.6, 45).add(F(q, 6, 3, 0.5, 46).mul(0.9));
      const crust = F(q, 90, 3, 0.7, 47).mul(0.35).add(0.9);
      m.assign(mix(m, vec3(0.36, 0.375, 0.3).mul(crust), smoothstep(0.42, 0.5, l1).mul(0.78)));
      m.assign(mix(m, vec3(0.1, 0.1, 0.092).mul(crust), smoothstep(0.5, 0.56, l2).mul(0.7)));
      m.assign(mix(m, vec3(0.42, 0.235, 0.05).mul(crust), smoothstep(0.66, 0.71, l3).mul(0.75)));
      void h; void b;
      return { albedo: m, rough: float(0.84).add(tone.mul(0.1)) };
    },
  },
  // ------------------------------------------------------------------------------------------
  moss: {
    height: (q) => {
      const p = q.add(vec2(F(q, 5, 4, 0.5, 1), F(q, 5, 4, 0.5, 2)).mul(0.03)).toVar();
      const c1 = W(p, 9, 1, 3), c2 = W(p, 23, 1, 4);
      const cushion = sqrt(max(float(1).sub(c1.x.mul(c1.x).mul(1.5)), 0)).mul(0.42).add(sqrt(max(float(1).sub(c2.x.mul(c2.x).mul(1.6)), 0)).mul(0.2));
      const c3 = W(q, 95, 1, 5), c4 = W(q, 210, 1, 6);
      const fuzz = c3.x.oneMinus().mul(0.13).add(c4.x.oneMinus().mul(0.1)).add(grain(q, 520, 3).mul(0.08));
      return { h: cushion.add(fuzz).add(F(q, 4, 3, 0.5, 7).mul(0.1)).add(0.05).clamp(0, 1), a: c3.z, b: c2.z, c: c4.x };
    },
    color: ({ q, h, a, b, c }) => {
      const v = F(q, 5, 5, 0.55, 11).mul(0.5).add(0.5);
      const deep = mix(vec3(0.018, 0.03, 0.006), vec3(0.036, 0.048, 0.009), v), tip = mix(vec3(0.085, 0.125, 0.018), vec3(0.175, 0.185, 0.038), v.mul(0.7).add(b.mul(0.3)));
      const g = mix(deep, tip, smoothstep(0.25, 0.92, h).mul(0.8).add(c.oneMinus().mul(0.3)).clamp(0, 1)).toVar();
      g.assign(mix(g, vec3(0.16, 0.115, 0.045), step(0.88, a).mul(0.45)));
      return { albedo: g, rough: float(0.97) };
    },
  },
  // ------------------------------------------------------------------------------------------
  stone: {
    height: (q) => {
      const p = q.add(vec2(F(q, 5, 4, 0.5, 1), F(q, 5, 4, 0.5, 2)).mul(0.03)).toVar();
      // Tooled face: slanting chisel strokes, mostly weathered away.
      const ph = p.x.mul(26).add(p.y.mul(17)).add(F(q, 7, 3, 0.5, 3).mul(1.4));
      const tool = pow(sin(ph.mul(6.2831853)).mul(0.5).add(0.5), 2).mul(smoothstep(0.05, 0.5, F(q, 4, 4, 0.5, 4))).mul(0.11);
      const body = F(p, 4, 6, 0.55, 5).mul(0.24).add(R(p, 11, 5, 0.55, 6).mul(0.15));
      const w = W(p, 30, 1, 7), w2 = W(p, 74, 1, 8);
      const holes = smoothstep(0.4, 0.12, w.x).mul(step(0.8, w.z)).mul(0.11).add(smoothstep(0.36, 0.1, w2.x).mul(step(0.62, w2.z)).mul(0.06));
      const flake = smoothstep(0.02, 0.14, F(q, 5, 5, 0.55, 9)).mul(0.13);
      return { h: float(0.42).add(body).add(tool).sub(holes).sub(flake).add(grain(q, 560, 1).sub(0.5).mul(0.03)).clamp(0, 1), a: holes, b: flake };
    },
    color: ({ q, a, b, ao, curve }) => {
      const t = F(q, 4, 5, 0.55, 21).mul(0.5).add(0.5);
      const m = mix(vec3(0.27, 0.235, 0.18), vec3(0.4, 0.35, 0.275), t).mul(grain(q, 760, 2).mul(0.22).add(0.89)).toVar();
      m.assign(mix(m, vec3(0.44, 0.38, 0.29), b.mul(3.2)));
      // Soot-dark crust where rain runs, pale scrubbed edges.
      const run = smoothstep(-0.05, 0.5, F(q.mul(vec2(1, 1)), [22, 3], 5, 0.55, 23));
      m.mulAssign(float(1).sub(run.mul(0.42)));
      m.mulAssign(mix(float(0.5), float(1), smoothstep(0.2, 0.85, ao)).mul(float(1).add(clamp(curve, -0.4, 0.6).mul(0.4))));
      const crust = F(q, 80, 3, 0.7, 47).mul(0.35).add(0.92);
      const l1 = F(q, 11, 5, 0.62, 31).add(F(q, 3, 3, 0.5, 32).mul(0.8)), l2 = F(q, 17, 5, 0.6, 33).add(F(q, 4, 3, 0.5, 34).mul(0.9)), l3 = F(q, 22, 5, 0.6, 35).add(F(q, 5, 3, 0.5, 36));
      m.assign(mix(m, vec3(0.43, 0.44, 0.37).mul(crust), smoothstep(0.34, 0.41, l1).mul(0.8)));
      m.assign(mix(m, vec3(0.13, 0.135, 0.115).mul(crust), smoothstep(0.42, 0.48, l2).mul(0.7)));
      m.assign(mix(m, vec3(0.46, 0.29, 0.07).mul(crust), smoothstep(0.6, 0.66, l3).mul(0.75)));
      void a;
      return { albedo: m, rough: float(0.9) };
    },
  },
  // ------------------------------------------------------------------------------------------
  oak: {
    height: (q) => {
      // Growth splits the bark into long plates; u is around the trunk, v along it.
      const p = q.add(vec2(F(q, [5, 3], 5, 0.5, 1).mul(0.05), F(q, [4, 4], 4, 0.5, 2).mul(0.03))).toVar();
      const c = W(p, [19, 5], 1, 3), c2 = W(p.add(vec2(F(q, 12, 3, 0.5, 5).mul(0.01), 0)), [43, 17], 1, 4);
      const fiss = smoothstep(0.015, 0.2, c.w), f2 = smoothstep(0.0, 0.12, c2.w);
      const plate = pow(fiss, 0.7).mul(0.6).add(f2.mul(0.16)).add(c.z.sub(0.5).mul(0.14)).add(c2.z.sub(0.5).mul(0.09));
      const fibre = F(p, [90, 14], 5, 0.62, 7).mul(0.12).add(R(p, 34, 4, 0.55, 8).mul(0.1)).sub(0.04);
      return { h: plate.add(fibre).add(0.1).clamp(0, 1), a: fiss, b: c.z, c: f2 };
    },
    color: ({ q, h, a, b, c }) => {
      const v = F(q, [18, 4], 5, 0.6, 11).mul(0.5).add(0.5);
      const top = mix(vec3(0.105, 0.085, 0.066), vec3(0.205, 0.178, 0.145), v.mul(0.75).add(b.mul(0.3)));
      const deep = vec3(0.026, 0.018, 0.012);
      const m = mix(deep, top, smoothstep(0.12, 0.75, h).mul(a.mul(0.5).add(0.5)).mul(c.mul(0.35).add(0.65))).toVar();
      // Green algae and grey lichen on the weather side.
      m.assign(mix(m, vec3(0.075, 0.095, 0.035), smoothstep(0.1, 0.55, F(q, 5, 5, 0.55, 12)).mul(0.42).mul(a)));
      m.assign(mix(m, vec3(0.3, 0.32, 0.265), smoothstep(0.46, 0.53, F(q, 15, 5, 0.62, 13).add(F(q, 4, 3, 0.5, 14).mul(0.7))).mul(0.6).mul(a)));
      return { albedo: m, rough: float(0.93) };
    },
  },
  // ------------------------------------------------------------------------------------------
  birch: {
    height: (q) => {
      const band = F(q, [3, 30], 4, 0.5, 1).mul(0.12);
      // Lenticels: short dark dashes across the grain.
      const w = W(q, [8, 74], 1, 3), w2 = W(q, [15, 130], 1, 4);
      const len = smoothstep(0.3, 0.12, w.x).mul(step(0.45, w.z)).add(smoothstep(0.3, 0.12, w2.x).mul(step(0.6, w2.z)).mul(0.6)).toVar();
      // Rough black scars where the skin has split.
      const s = F(q, [4, 3], 5, 0.55, 5).add(F(q, 14, 4, 0.6, 6).mul(0.35));
      const scar = smoothstep(0.34, 0.48, s).toVar();
      const peel = smoothstep(0.02, 0.0, abs(F(q, [4, 9], 4, 0.5, 8).sub(0.12))).mul(0.07);
      return { h: float(0.55).add(band).sub(len.mul(0.2)).add(peel).sub(scar.mul(0.25)).add(scar.mul(R(q, 26, 4, 0.55, 9)).mul(0.5)).clamp(0, 1), a: len, b: scar, c: peel };
    },
    color: ({ q, a, b, c }) => {
      const v = F(q, [3, 16], 5, 0.55, 11).mul(0.5).add(0.5);
      const m = mix(vec3(0.5, 0.455, 0.395), vec3(0.7, 0.675, 0.63), v).toVar();
      m.assign(mix(m, vec3(0.44, 0.31, 0.215), smoothstep(0.3, 0.8, F(q, [5, 7], 4, 0.5, 12)).mul(0.5).add(c.mul(1.5))));
      m.assign(mix(m, vec3(0.085, 0.07, 0.058), a.mul(0.82).clamp(0, 1)));
      m.assign(mix(m, vec3(0.045, 0.038, 0.033).mul(F(q, 40, 3, 0.6, 14).add(1.4)), b));
      m.assign(mix(m, vec3(0.2, 0.225, 0.14), smoothstep(0.25, 0.7, F(q, 5, 5, 0.6, 13)).mul(0.3)));
      return { albedo: m, rough: mix(float(0.62), float(0.92), b) };
    },
  },
  // ------------------------------------------------------------------------------------------
  seabed: {
    height: (q) => {
      // Wave ripples: longer, higher and sharper-crested than wind ripples, and they fork.
      const w = F(q, 3, 4, 0.5, 1).mul(0.13).add(F(q, 7, 3, 0.5, 2).mul(0.03));
      const ph = q.x.mul(17).add(q.y.mul(2)).add(w.mul(12)).toVar();
      const s = abs(fract(ph).sub(0.5)).mul(2);
      const ripple = pow(float(1).sub(pow(s, 1.25)), 1.5).mul(smoothstep(-0.55, 0.15, F(q, 3, 3, 0.5, 7)).mul(0.8).add(0.2));
      const h = float(0.24).add(ripple.mul(0.42)).add(F(q, 5, 5, 0.5, 6).mul(0.14)).add(grain(q, 700, 3).sub(0.5).mul(0.03)).toVar();
      const hit = newHit(float(-1));
      scatter(q, 13, 1, 40, [0.06, 0.24], hit, (p, r, r2) => {
        const l = length(p.mul(vec2(1, mix(1.1, 1.8, r.x))));
        return { inside: float(0.8).sub(l).mul(step(0.74, r2.y)), h: sqrt(max(float(0.66).sub(l.mul(l)), 0)).mul(0.2).add(0.01) };
      }, () => h.sub(0.04));
      const on = step(-0.5, hit.best).toVar();
      return { h: max(h, hit.best), a: on, id: hit.id, b: ripple };
    },
    color: ({ q, id, a, b }) => {
      const base = mix(vec3(0.44, 0.385, 0.29), vec3(0.62, 0.565, 0.46), F(q, 4, 4, 0.55, 12).mul(0.35).add(0.35).add(b.mul(0.45)));
      const s = base.mul(grain(q, 900, 21).mul(0.36).add(0.82));
      const st = mix(vec3(0.6, 0.55, 0.47), vec3(0.2, 0.18, 0.155), step(0.5, id));
      return { albedo: mix(s, st, a), rough: float(0.9) };
    },
  },
  // ------------------------------------------------------------------------------------------
  plank: {
    height: (q) => {
      // Grain runs along v. Knots push it aside; the soft wood between the rings has weathered away.
      const kn = W(q, [5, 3], 1, 3), has = step(0.62, kn.z);
      const near = smoothstep(0.34, 0.02, kn.x).mul(has).toVar();
      const x = q.x.add(F(q, [4, 2], 4, 0.5, 1).mul(0.035)).add(near.mul(near).mul(0.03).mul(kn.z.sub(0.8).sign())).toVar();
      const ring = F(vec2(x, q.y), [58, 2], 3, 0.55, 5).mul(0.5).add(0.5);
      const fine = F(vec2(x, q.y), [190, 5], 3, 0.6, 6).mul(0.5).add(0.5), hair = grain(vec2(x, q.y.mul(0.045)), 620, 7);
      // Drying cracks: long, thin, along the grain, starting and stopping.
      const c = abs(F(vec2(x, q.y), [23, 1], 3, 0.5, 9)), crack = smoothstep(0.032, 0.0, c).mul(smoothstep(0.05, 0.4, F(q, [7, 3], 3, 0.5, 10))).toVar();
      const eye = smoothstep(0.16, 0.05, kn.x).mul(has).toVar();
      const h = float(0.52).add(ring.sub(0.5).mul(0.3)).add(fine.sub(0.5).mul(0.2)).add(hair.sub(0.5).mul(0.08)).sub(crack.mul(0.42)).add(eye.mul(0.12));
      return { h: clamp(h, 0, 1), a: ring, b: crack, c: eye, d: near };
    },
    color: ({ q, h, a, b, c, d }) => {
      const t = F(q, [5, 2], 4, 0.55, 21).mul(0.5).add(0.5);
      // Silvered by sun and salt, with brown heartwood showing where it is worn.
      const grey = mix(vec3(0.27, 0.245, 0.215), vec3(0.43, 0.4, 0.355), t.mul(0.6).add(a.mul(0.4)));
      const brown = mix(vec3(0.17, 0.108, 0.062), vec3(0.3, 0.2, 0.12), a);
      const m = mix(grey, brown, smoothstep(0.1, 0.6, F(q, [4, 2], 5, 0.55, 22)).mul(0.7)).toVar();
      m.mulAssign(smoothstep(0.1, 0.85, h).mul(0.62).add(0.5));
      m.assign(mix(m, vec3(0.05, 0.036, 0.025), max(b.mul(0.85), c.mul(0.72))));
      m.assign(mix(m, vec3(0.13, 0.082, 0.05), d.mul(0.3)));
      return { albedo: m, rough: float(0.82).add(t.mul(0.12)) };
    },
  },
};

export class Materials {
  readonly rt: RT;
  readonly albedoH: THREE.Texture;
  readonly nra: THREE.Texture;

  constructor(readonly size: number) {
    this.rt = makeRT(size, size, { type: THREE.UnsignedByteType, count: 2, layers: LAYERS.length, mips: true, wrap: 'repeat', anisotropy: 8, name: 'mat' });
    this.albedoH = this.rt.textures[0];
    this.nra = this.rt.textures[1];
  }

  /** Bakes one layer per call to `step`, so the page stays responsive. */
  async bake(r: Renderer, step: (done: number, total: number) => Promise<void>, only?: LayerName[]) {
    const S = this.size;
    const tmp = makeRT(S, S, { type: THREE.FloatType, count: 2, filter: 'nearest', wrap: 'repeat', name: 'mat.tmp' });
    const names = only ?? [...LAYERS];
    for (let k = 0; k < names.length; k++) {
      const name = names[k], rec = recipes[name], { size, amp } = TILE[name];
      const out = (i: 0 | 1) => Fn(() => {
        const o = rec.height(uv().toVar());
        const z = float(0);
        return i === 0 ? vec4(o.h, o.id ?? z, o.x ?? z, o.y ?? z) : vec4(o.a ?? z, o.b ?? z, o.c ?? z, o.d ?? z);
      })();
      const p1 = new Pass(`mat.${name}.height`, [out(0), out(1)]);
      p1.render(r, tmp);

      const t0 = tmp.textures[0], t1 = tmp.textures[1];
      const second = (i: 0 | 1) => Fn(() => {
        const q = uv().toVar(), px = ivec2(q.mul(S)).toVar();
        const at = (x: N, y: N) => textureLoad(t0, ivec2(mod(vec2(px).add(vec2(x, y)).add(S), S))).x;
        const c0 = textureLoad(t0, px).toVar(), c1 = textureLoad(t1, px).toVar();
        const h = c0.x.toVar();
        const L = at(-1, 0).toVar(), Rr = at(1, 0).toVar(), D = at(0, -1).toVar(), Up = at(0, 1).toVar();
        const k2 = float((amp * S) / (2 * size));
        const n = normalize(vec3(L.sub(Rr).mul(k2), D.sub(Up).mul(k2), 1)).toVar();
        // Occlusion and curvature from the surrounding height field at growing radii.
        const occ = float(0).toVar(), cur = float(0).toVar();
        Loop({ start: int(0), end: int(40), type: 'int', condition: '<', name: 'ai' }, ({ ai }: N) => {
          const f = float(ai);
          const rad = pow(float(1.13), f).mul(1.6).mul(S / 2048), an = f.mul(2.399963);
          const s = at(floor(cos(an).mul(rad).add(0.5)), floor(sin(an).mul(rad).add(0.5))).toVar();
          const rise = s.sub(h).mul((amp * S) / size).div(max(rad, 1));
          occ.addAssign(saturate(rise.div(sqrt(rise.mul(rise).add(1)))).div(40));
          cur.addAssign(h.sub(s).div(40));
        });
        const ao = pow(saturate(float(1).sub(occ.mul(1.55))), 1.35).toVar();
        const col = rec.color({ q, h, id: c0.y, x: c0.z, y: c0.w, a: c1.x, b: c1.y, c: c1.z, d: c1.w, ao, slope: n.z, curve: cur.mul(6) });
        return i === 0 ? vec4(sqrt(clamp(col.albedo, 0, 1)), h) : vec4(n.xy.mul(0.5).add(0.5), col.rough, ao);
      })();
      const p2 = new Pass(`mat.${name}`, [second(0), second(1)]);
      p2.render(r, this.rt, LAYERS.indexOf(name));
      await step(k + 1, names.length);
      p1.dispose();
      p2.dispose();
    }
    tmp.dispose();
  }

  layer(name: LayerName): number {
    return LAYERS.indexOf(name);
  }
}
void exp; void hash22; void uniform; void texture; void min; void G;
