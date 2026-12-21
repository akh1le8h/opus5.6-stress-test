// What the sea leaves on the sand: pebbles, shells, dried weed, twigs and driftwood.
import * as THREE from 'three/webgpu';
import { abs, atan, float, fract, length, max, mix, normalize, pow, sin, smoothstep, step, vec2, vec3, type N } from '../gfx/tsl';
import type { Surface } from '../gfx/gbuffer';
import { noiseTex } from '../gfx/noisetex';
import type { Shadows } from '../gfx/shadows';
import type { Surf } from '../water/surf';
import type { Ground } from './ground';
import { ROCKS } from './layout';
import { noise3, Rng, smooth } from './math';
import { shoreDist } from './heightfield';
import { gridGeometry, joinGeometry, rest, Scatter, sow, type Piece, type PieceInput } from './scatter';
import { bumpUv } from './tree';
import { Surfaces } from './surfaces';

/** Darkens and polishes a surface where the last waves have wetted it. */
export function soak(s: Surface, surf: Surf, p: N): Surface {
  const w = surf.sand(p.xz, p.y);
  const k = max(w.wet, smoothstep(0.03, -0.02, p.y)).toVar();
  return { ...s, albedo: pow(max(s.albedo, 1e-4), vec3(mix(float(1), float(1.2), k))).mul(mix(float(1), float(0.66), k)), rough: mix(s.rough, float(0.2), k.mul(0.85)) };
}

function pebble(seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.getAttribute('position'), r = new Rng(seed), sx = r.range(0.75, 1), sy = r.range(0.42, 0.62), sz = r.range(0.62, 0.9);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + 0.17 * noise3(v.x * 1.1, v.y * 1.1, v.z * 1.1, seed) + 0.05 * noise3(v.x * 2.7, v.y * 2.7, v.z * 2.7, seed + 1);
    p.setXYZ(i, v.x * sx * k, v.y * sy * k, v.z * sz * k);
  }
  g.computeVertexNormals();
  // Icosahedron faces are split; rebuild smooth normals from the direction instead.
  const n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) { v.set(p.getX(i) / sx ** 2, p.getY(i) / sy ** 2, p.getZ(i) / sz ** 2).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  return g;
}

/** Ribbed cockle or scallop, lying hollow side down. */
function cockle(ribs: number, tall: number): THREE.BufferGeometry {
  return gridGeometry(ribs * 4, 10, (u, v) => {
    const a = (u - 0.5) * 2.5, e = 1 - 0.09 * Math.abs(u - 0.5) ** 2 * 8, r = v * e;
    const rib = 0.035 * Math.cos(u * ribs * 6.2832) * v * (1 - 0.3 * v);
    const dome = tall * Math.sqrt(Math.max(0, 1 - (r * 0.98) ** 2)) * (0.35 + 0.65 * Math.sin(Math.min(v * 2.4, 1.57)));
    return [Math.sin(a) * r, dome + rib, (0.45 - Math.cos(a) * r) * -1];
  }, (_, v) => 0.7 + 0.3 * v);
}

/** Tall spiral shell lying on its side. */
function whelk(): THREE.BufferGeometry {
  const turns = 5.2;
  return gridGeometry(92, 12, (u, v) => {
    const t = u * turns, g = Math.exp(0.44 * (t - turns)), a = t * 6.2832, b = v * 6.2832;
    const rr = g * 0.36, cx = g * 0.34;
    const x = (cx + rr * Math.cos(b)) * Math.cos(a), z = (cx + rr * Math.cos(b)) * Math.sin(a), y = rr * Math.sin(b) * 1.12 - g * 1.7 + 0.8;
    return [y, x + 0.36, z];
  });
}

/** Tangle of dried weed: flat ribbons, curled and overlapping, with a few bladders. */
function weed(seed: number): THREE.BufferGeometry {
  const r = new Rng(seed), parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 13; k++) {
    let x = r.range(-0.35, 0.35), z = r.range(-0.22, 0.22), h = r.range(0, 6.28), y = r.range(0.01, 0.05), pitch = r.range(-0.2, 0.5);
    const path: number[][] = [], n = 13, w = r.range(0.007, 0.021), bend = r.range(-0.5, 0.5);
    for (let i = 0; i <= n; i++) {
      path.push([x, Math.max(y, 0.004), z, h, w * Math.sin(((i + 0.6) / (n + 0.9)) * 3.14)]);
      h += bend * 0.6 + r.range(-0.35, 0.35); pitch = pitch * 0.72 + r.range(-0.42, 0.34) - (y > 0.09 ? 0.35 : 0);
      x += Math.cos(h) * 0.046; z += Math.sin(h) * 0.046; y += Math.sin(pitch) * 0.04;
    }
    const roll = r.range(-1.1, 1.1);
    parts.push(gridGeometry(2, n, (u, v) => {
      const p = path[Math.round(v * n)], s = (u - 0.5) * 2, c = Math.cos(roll + v * 2.2), q = Math.sin(roll + v * 2.2);
      return [p[0] - Math.sin(p[3]) * s * p[4] * c, p[1] + Math.abs(s * p[4] * q) + 0.004 * s * s, p[2] + Math.cos(p[3]) * s * p[4] * c];
    }, () => 0.75));
  }
  return joinGeometry(parts);
}

/** A stick or log, worn smooth, split at the ends. Lies along x, unit length. */
function drift(seed: number, thick: number, forks: number): THREE.BufferGeometry {
  const r = new Rng(seed), parts: THREE.BufferGeometry[] = [];
  const limb = (from: THREE.Vector3, dir: THREE.Vector3, L: number, R: number, end: number) => {
    const n = 26, seg = 14, c: THREE.Vector3[] = [], d = dir.clone();
    let p = from.clone();
    for (let i = 0; i <= n; i++) {
      c.push(p.clone());
      const w = 0.16;
      d.x += w * noise3(p.x * 4, p.y * 4, seed); d.y += w * 0.6 * noise3(p.y * 4 + 9, p.x * 4, seed) - 0.04 * d.y; d.z += w * noise3(p.z * 4 + 3, p.x * 4, seed);
      d.normalize();
      p = p.clone().addScaledVector(d, L / n);
    }
    parts.push(gridGeometry(seg, n, (u, v) => {
      const i = Math.round(v * n), a = u * 6.2832, t = c[Math.min(i + 1, n)].clone().sub(c[Math.max(i - 1, 0)]).normalize();
      const s = new THREE.Vector3(0, 1, 0).cross(t).normalize(), b = t.clone().cross(s);
      const taper = R * (1 - (1 - end) * v) * Math.pow(Math.min(1, Math.min(v, 1 - v) * 26 + 0.12), 0.45);
      const k = taper * (1 + 0.2 * noise3(Math.cos(a) * 1.3, Math.sin(a) * 1.3, v * 5, seed + 7) + 0.09 * noise3(Math.cos(a) * 3, Math.sin(a) * 3, v * 13, seed + 8));
      const q = c[i].clone().addScaledVector(s, Math.cos(a) * k).addScaledVector(b, Math.sin(a) * k);
      return [q.x, q.y, q.z];
    }, (u) => 0.72 + 0.28 * Math.sin(u * 6.2832)));
    // uv.y should measure length in metres of texture, not 0..1.
    const uv = parts[parts.length - 1].getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(0.12, R * 6.28), uv.getY(i) * L);
    return c;
  };
  const main = limb(new THREE.Vector3(-0.5, thick * 0.62, 0), new THREE.Vector3(1, r.range(-0.04, 0.05), 0), 1, thick, 0.5);
  for (let i = 0; i < forks; i++) {
    const at = main[Math.floor(r.range(0.35, 0.85) * 26)], s = r.sign();
    limb(at, new THREE.Vector3(r.range(0.45, 0.9), r.range(0.05, 0.55), s * r.range(0.4, 0.9)).normalize(), r.range(0.18, 0.42), thick * r.range(0.32, 0.55), 0.35);
  }
  return joinGeometry(parts);
}

export function wood(surf: Surfaces, i: PieceInput, sea: Surf, tone: N): Surface {
  const q = i.uv.mul(i.size).add(i.t.xy.mul(7)).toVar();
  const s = surf.sample('plank', q, Surfaces.gradients(q), 0.8);
  const alb = s.albedo.mul(tone).mul(noiseTex(i.p.xz.mul(0.8)).x.mul(0.5).add(0.78));
  return soak({ albedo: alb, normal: bumpUv(i.n, i.p, i.uv, s.slope.mul(1.2)), rough: s.rough, ao: s.ao.mul(i.ao), f0: float(0.035) }, sea, i.p);
}

export function dressBeach(g: Ground, surfaces: Surfaces, sea: Surf, scene: THREE.Scene, shadows: Shadows, amount: number) {
  const r = new Rng(4711), box: [number, number, number, number] = [-20, 12, -26, 27];
  const dry = (x: number, z: number) => g.at(x, z) > -0.25;
  const clear = (x: number, z: number) => ROCKS.every((k) => Math.hypot(x - k.x, z - k.z) > k.r * 0.85);
  const n = (c: number) => Math.round(c * amount);

  // Pebbles: thick in the shingle, sparse everywhere else, a few in the shallows.
  const kinds = [1, 2, 3, 4].map(pebble);
  const spots = sow(r, n(5200), box, (x, z) => (clear(x, z) && g.at(x, z) > -0.9 ? Math.min(1, 0.012 + 0.95 * g.mask('A', 2, x, z) ** 2 + 0.1 * g.mask('A', 3, x, z)) * (g.mask('B', 0, x, z) > 0.4 ? 0.2 : 1) : 0), 30);
  kinds.forEach((geo, k) => new Scatter(`pebble${k}`, geo, spots.filter((_, i) => i % 4 === k).map(([x, z]) => {
    const s = 0.008 + 0.042 * r.next() ** 2.6 + (r.next() < 0.03 ? 0.05 : 0);
    return rest(g, r, x, z, s, r.range(0.05, 0.3), 0.35);
  }), (i) => {
    const t = i.t;
    const base = mix(vec3(0.15, 0.145, 0.138), vec3(0.36, 0.335, 0.295), t.x).toVar();
    base.assign(mix(base, mix(vec3(0.27, 0.2, 0.145), vec3(0.17, 0.12, 0.09), t.x), step(0.7, t.y)));
    base.assign(mix(base, vec3(0.54, 0.51, 0.46), step(0.93, t.y)));
    base.mulAssign(noiseTex(i.l.xz.mul(0.9).add(t.xy.mul(9))).x.mul(0.6).add(0.72));
    const band = smoothstep(0.09, 0.03, abs(i.l.y.add(i.l.x.mul(t.z.sub(0.5))).sub(t.x.mul(0.3)))).mul(step(0.8, t.z));
    return soak({ albedo: mix(base, vec3(0.5, 0.47, 0.42), band.mul(0.7)), normal: i.n, rough: mix(float(0.55), float(0.85), t.z), ao: smoothstep(-0.5, 0.2, i.l.y).mul(0.6).add(0.4) }, sea, i.p);
  }, scene, shadows, { cascades: [0, 1] }));

  // Shells.
  const shelly = (x: number, z: number) => { const d = shoreDist(x, z, true); return dry(x, z) && clear(x, z) && g.at(x, z) > 0.03 ? 0.05 * smooth(11, 6, d) + 0.8 * g.mask('A', 3, x, z) + 0.12 * g.mask('A', 2, x, z) : 0; };
  const shell = (i: PieceInput, spiral: boolean): Surface => {
    const t = i.t, v = i.uv.y, u = i.uv.x;
    const cream = mix(vec3(0.66, 0.58, 0.47), vec3(0.76, 0.72, 0.65), t.x);
    const warm = mix(vec3(0.55, 0.3, 0.2), vec3(0.42, 0.25, 0.24), t.y);
    const bands = spiral ? smoothstep(0.3, 0.7, sin(v.mul(25).add(u.mul(60))).mul(0.5).add(0.5)) : smoothstep(0.25, 0.75, sin(v.mul(30).add(t.z.mul(6)).add(noiseTex(i.uv.mul(2)).x.mul(3))).mul(0.5).add(0.5));
    const c = mix(cream, warm, bands.mul(t.y.mul(0.6).add(0.1))).mul(noiseTex(i.uv.mul(3).add(t.xy)).x.mul(0.4).add(0.78));
    return soak({ albedo: c, normal: i.n, rough: float(0.42).add(t.z.mul(0.25)), ao: i.ao.mul(0.9), trans: float(0.05), f0: float(0.05) }, sea, i.p);
  };
  const put = (count: number, size: [number, number], sink: number) => sow(r, n(count), box, shelly).map(([x, z]) => rest(g, r, x, z, r.range(...size), sink, 0.3));
  new Scatter('cockle', cockle(9, 0.42), put(190, [0.012, 0.03], 0.1), (i) => shell(i, false), scene, shadows, { side: THREE.DoubleSide, cascades: [0] });
  new Scatter('scallop', cockle(13, 0.24), put(70, [0.02, 0.042], 0.05), (i) => shell(i, false), scene, shadows, { side: THREE.DoubleSide, cascades: [0] });
  new Scatter('whelk', whelk(), put(80, [0.014, 0.034], 0.16), (i) => shell(i, true), scene, shadows, { side: THREE.DoubleSide, cascades: [0] });

  // Dried weed and twigs along the strand lines.
  const strand = (x: number, z: number) => (clear(x, z) && dry(x, z) ? g.mask('A', 3, x, z) ** 1.5 : 0);
  [11, 12, 13].forEach((s) => new Scatter(`weed${s}`, weed(s), sow(r, n(135), box, strand).map(([x, z]) => rest(g, r, x, z, r.range(0.45, 1.05), 0.006, 0.1)), (i) => {
    const c = mix(vec3(0.028, 0.02, 0.01), vec3(0.085, 0.062, 0.026), i.t.x.mul(0.6).add(noiseTex(i.uv.add(i.t.xy)).x.mul(0.4)));
    return soak({ albedo: mix(c, vec3(0.05, 0.062, 0.018), step(0.8, i.t.y)), normal: i.n, rough: float(0.55), ao: i.ao, trans: float(0.25), f0: float(0.045) }, sea, i.p);
  }, scene, shadows, { side: THREE.DoubleSide }));

  const twigs = [21, 22, 23].map((s, k) => drift(s, 0.021 + 0.008 * k, k));
  const lay = (x: number, z: number, L: number, sink = 0.004): Piece => { const p = rest(g, r, x, z, L, 0, 0.03); p.pos.y -= sink; return p; };
  twigs.forEach((geo, k) => new Scatter(`twig${k}`, geo, sow(r, n(75), box, (x, z) => strand(x, z) + 0.012 * smooth(10, 5, shoreDist(x, z, true)) * (dry(x, z) && clear(x, z) ? 1 : 0)).map(([x, z]) => lay(x, z, r.range(0.12, 0.6))),
    (i) => wood(surfaces, i, sea, mix(vec3(0.62, 0.55, 0.47), vec3(1.05, 1.0, 0.93), i.t.x)), scene, shadows));

  // A few pieces big enough to sit on, placed by hand.
  const logs: [number, number, number, number, number][] = [[-1.7, 12.6, 2.6, 0.5, 31], [2.9, 3.4, 1.7, 2.2, 32], [-0.4, -5.4, 1.25, 1.1, 33], [-7.0, 18.6, 1.9, 2.7, 34], [-3.4, -14.6, 2.2, 1.9, 35], [1.3, 8.2, 0.9, 0.2, 36]];
  for (const [x, z, L, yaw, seed] of logs) {
    const p = lay(x, z, L, 0.03 * L);
    const nrm = g.normalAt(x, z, new THREE.Vector3(), 0.4);
    p.quat.setFromUnitVectors(UP, nrm).multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
    new Scatter(`log${seed}`, drift(seed, 0.055 + 0.012 * (seed % 3), 1 + (seed % 3)), [p], (i) => wood(surfaces, i, sea, vec3(1.0, 0.95, 0.88)), scene, shadows, { cascades: [0, 1, 2] });
  }
}
const UP = new THREE.Vector3(0, 1, 0);
void atan; void fract; void length; void normalize; void vec2;
