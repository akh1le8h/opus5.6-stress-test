// Procedural noise in TSL. Everything takes a lattice period, so baked textures tile exactly.
import {
  abs, dot, float, floor, fn, fract, int, Loop, max, min, mix, mod, normalize, select, sqrt, uint,
  uvec2, uvec3, vec2, vec3, vec4, type N,
} from './tsl';

const K = 1664525;

const pcg2 = fn('pcg2', 'uvec2', [['p', 'uvec2']], ([p]) => {
  const v = p.mul(uvec2(K)).add(uvec2(1013904223)).toVar();
  v.x.addAssign(v.y.mul(uint(K)));
  v.y.addAssign(v.x.mul(uint(K)));
  v.assign(v.bitXor(v.shiftRight(uvec2(16))));
  v.x.addAssign(v.y.mul(uint(K)));
  v.y.addAssign(v.x.mul(uint(K)));
  v.assign(v.bitXor(v.shiftRight(uvec2(16))));
  return v;
});

const pcg3 = fn('pcg3', 'uvec3', [['p', 'uvec3']], ([p]) => {
  const v = p.mul(uvec3(K)).add(uvec3(1013904223)).toVar();
  v.x.addAssign(v.y.mul(v.z));
  v.y.addAssign(v.z.mul(v.x));
  v.z.addAssign(v.x.mul(v.y));
  v.assign(v.bitXor(v.shiftRight(uvec3(16))));
  v.x.addAssign(v.y.mul(v.z));
  v.y.addAssign(v.z.mul(v.x));
  v.z.addAssign(v.x.mul(v.y));
  return v;
});

const INV = 1 / 4294967295;
// Lattice coordinates are offset so negative cells hash like any others.
const OFF = 32768;

/** Two uniform randoms in 0..1 for an integer cell. */
export const hash22 = fn('hash22', 'vec2', [['p', 'vec2']], ([p]) =>
  vec2(pcg2(uvec2(floor(p).add(OFF)))).mul(INV));

export const hash21 = fn('hash21', 'float', [['p', 'vec2']], ([p]) => hash22(p).x);

export const hash33 = fn('hash33', 'vec3', [['p', 'vec3']], ([p]) =>
  vec3(pcg3(uvec3(floor(p).add(OFF)))).mul(INV));

export const hash31 = fn('hash31', 'float', [['p', 'vec3']], ([p]) => hash33(p).x);

const fade2 = (f: N) => f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10));

/** Gradient noise, about -1..1, with period `per` (in cells). */
export const gnoise2 = fn('gnoise2', 'float', [['p', 'vec2'], ['per', 'vec2'], ['seed', 'float']], ([p, per, seed]) => {
  const i = floor(p).toVar();
  const f = fract(p).toVar();
  const w = fade2(f).toVar();
  const g = (ox: number, oy: number) => {
    const c = mod(i.add(vec2(ox, oy)), per);
    const h = hash22(c.add(vec2(seed.mul(17), seed.mul(59)))).mul(2).sub(1);
    return dot(normalize(h.add(1e-4)), f.sub(vec2(ox, oy)));
  };
  return mix(mix(g(0, 0), g(1, 0), w.x), mix(g(0, 1), g(1, 1), w.x), w.y).mul(1.5);
});

/** Value noise 0..1. */
export const vnoise2 = fn('vnoise2', 'float', [['p', 'vec2'], ['per', 'vec2'], ['seed', 'float']], ([p, per, seed]) => {
  const i = floor(p).toVar();
  const w = fade2(fract(p)).toVar();
  const h = (ox: number, oy: number) => hash21(mod(i.add(vec2(ox, oy)), per).add(vec2(seed.mul(31), seed.mul(7))));
  return mix(mix(h(0, 0), h(1, 0), w.x), mix(h(0, 1), h(1, 1), w.x), w.y);
});

export const gnoise3 = fn('gnoise3', 'float', [['p', 'vec3'], ['per', 'float']], ([p, per]) => {
  const i = floor(p).toVar();
  const f = fract(p).toVar();
  const w = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10)).toVar();
  const g = (x: number, y: number, z: number) => {
    const h = hash33(mod(i.add(vec3(x, y, z)), vec3(per))).mul(2).sub(1);
    return dot(normalize(h.add(1e-4)), f.sub(vec3(x, y, z)));
  };
  const a = mix(mix(g(0, 0, 0), g(1, 0, 0), w.x), mix(g(0, 1, 0), g(1, 1, 0), w.x), w.y);
  const b = mix(mix(g(0, 0, 1), g(1, 0, 1), w.x), mix(g(0, 1, 1), g(1, 1, 1), w.x), w.y);
  return mix(a, b, w.z).mul(1.4);
});

/** Fractal gradient noise, about -1..1. */
export const fbm2 = fn('fbm2', 'float', [['p', 'vec2'], ['per', 'vec2'], ['oct', 'int'], ['gain', 'float'], ['seed', 'float']],
  ([p, per, oct, gain, seed]) => {
    const a = float(1).toVar(), s = float(0).toVar(), n = float(0).toVar();
    const q = p.toVar(), r = per.toVar(), sd = seed.toVar();
    Loop({ start: int(0), end: oct, type: 'int', condition: '<' }, () => {
      s.addAssign(gnoise2(q, r, sd).mul(a));
      n.addAssign(a);
      a.mulAssign(gain);
      q.mulAssign(2);
      r.mulAssign(2);
      sd.addAssign(1);
    });
    return s.div(n);
  });

/** Ridged multifractal 0..1: sharp crests, smooth hollows. */
export const ridged2 = fn('ridged2', 'float', [['p', 'vec2'], ['per', 'vec2'], ['oct', 'int'], ['gain', 'float'], ['seed', 'float']],
  ([p, per, oct, gain, seed]) => {
    const a = float(1).toVar(), s = float(0).toVar(), n = float(0).toVar(), w = float(1).toVar();
    const q = p.toVar(), r = per.toVar(), sd = seed.toVar();
    Loop({ start: int(0), end: oct, type: 'int', condition: '<' }, () => {
      const v = float(1).sub(abs(gnoise2(q, r, sd))).toVar();
      v.mulAssign(v);
      s.addAssign(v.mul(a).mul(w));
      n.addAssign(a);
      w.assign(min(float(1), max(float(0), v.mul(1.6))));
      a.mulAssign(gain);
      q.mulAssign(2);
      r.mulAssign(2);
      sd.addAssign(1);
    });
    return s.div(n);
  });

/** Cellular noise: (F1, F2, random id of the nearest cell, distance to the nearest cell edge). */
export const worley2 = fn('worley2', 'vec4', [['p', 'vec2'], ['per', 'vec2'], ['jit', 'float'], ['seed', 'float']],
  ([p, per, jit, seed]) => {
    const i = floor(p).toVar();
    const f = fract(p).toVar();
    const f1 = float(9).toVar(), f2 = float(9).toVar(), id = float(0).toVar();
    const best = vec2(0).toVar();
    Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'yy' }, ({ yy }: N) => {
      Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'xx' }, ({ xx }: N) => {
        const o = vec2(float(xx), float(yy)).toVar();
        const c = mod(i.add(o), per).add(vec2(seed.mul(13), seed.mul(29))).toVar();
        const h = hash22(c).toVar();
        const d = o.add(h.sub(0.5).mul(jit)).add(0.5).sub(f).toVar();
        const l = dot(d, d).toVar();
        const nearer = l.lessThan(f1).toVar();
        f2.assign(select(nearer, f1, min(f2, l)));
        id.assign(select(nearer, hash21(c.add(101)), id));
        best.assign(select(nearer, d, best));
        f1.assign(min(f1, l));
      });
    });
    // Exact distance to the border between the two closest cells.
    const edge = float(9).toVar();
    Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'yy' }, ({ yy }: N) => {
      Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'xx' }, ({ xx }: N) => {
        const o = vec2(float(xx), float(yy)).toVar();
        const c = mod(i.add(o), per).add(vec2(seed.mul(13), seed.mul(29))).toVar();
        const d = o.add(hash22(c).sub(0.5).mul(jit)).add(0.5).sub(f).toVar();
        const e = d.sub(best).toVar();
        const l2 = dot(e, e).toVar();
        edge.assign(select(l2.greaterThan(1e-5), min(edge, dot(d.add(best).mul(0.5), e.div(sqrt(max(l2, 1e-6))))), edge));
      });
    });
    return vec4(sqrt(f1), sqrt(f2), id, edge);
  });

/** 3D cellular F1, squared distance, period in cells. */
export const worley3 = fn('worley3', 'float', [['p', 'vec3'], ['per', 'float']], ([p, per]) => {
  const i = floor(p).toVar();
  const f = fract(p).toVar();
  const f1 = float(9).toVar();
  Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'zz' }, ({ zz }: N) => {
    Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'yy' }, ({ yy }: N) => {
      Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'xx' }, ({ xx }: N) => {
        const o = vec3(float(xx), float(yy), float(zz)).toVar();
        const d = o.add(hash33(mod(i.add(o), vec3(per)))).sub(f).toVar();
        f1.assign(min(f1, dot(d, d)));
      });
    });
  });
  return f1;
});

export const remap = (x: N, a: N, b: N, c: N, d: N): N =>
  float(x).sub(a).div(float(b).sub(a)).clamp(0, 1).mul(float(d).sub(c)).add(c);

/** Interleaved gradient noise: a cheap, well-spread per-pixel random for jittering ray marches. */
export const ign = fn('ign', 'float', [['p', 'vec2'], ['frame', 'float']], ([p, frame]) => {
  const q = p.add(frame.mul(5.588238));
  return fract(fract(dot(q, vec2(0.06711056, 0.00583715))).mul(52.9829189));
});
