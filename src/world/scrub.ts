// Coastal scrub. Near bushes are grown like the tree, leaf by leaf; the hills are covered with light
// clumps that keep a leafy outline and shade like rounded, wind-pruned bushes.
import * as THREE from 'three/webgpu';
import { attribute, float, Fn, mix, normalize, pow, smoothstep, varyingProperty, vec3, vec4, type N } from '../gfx/tsl';
import { U } from '../gfx/frame';
import { shadowMaterial, surfaceMaterial } from '../gfx/gbuffer';
import type { Shadows } from '../gfx/shadows';
import { swayAt } from '../gfx/wind';
import type { Ground } from './ground';
import { FAR, HUT, ROCKS } from './layout';
import { fbm2, noise2, noise3, Rng, smooth } from './math';
import { hutDist } from './heightfield';
import { Surfaces } from './surfaces';
import { Bark, Leaves, type LeafLook } from './tree';
import type { TreeData } from './treegen';

/** Copies one grown shrub to many places, baking the placement into the leaf records. */
function replant(src: TreeData[], spots: { x: number; y: number; z: number; yaw: number; s: number; k: number }[]): TreeData {
  const nl = spots.reduce((a, p) => a + src[p.k].leaves.count, 0);
  const a = new Float32Array(nl * 4), q = new Float32Array(nl * 4), b = new Float32Array(nl * 4);
  const nv = spots.reduce((t, p) => t + src[p.k].bark.pos.length / 3, 0), ni = spots.reduce((t, p) => t + src[p.k].bark.idx.length, 0);
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), aux = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let l = 0, v = 0, i = 0;
  const Q = new THREE.Quaternion(), R = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const p of spots) {
    const t = src[p.k], c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    R.setFromAxisAngle(up, p.yaw);
    for (let k = 0; k < t.leaves.count; k++, l++) {
      const x = t.leaves.a[k * 4], y = t.leaves.a[k * 4 + 1], z = t.leaves.a[k * 4 + 2];
      a.set([p.x + (c * x + s * z) * p.s, p.y + y * p.s, p.z + (-s * x + c * z) * p.s, t.leaves.a[k * 4 + 3] * (0.4 + 0.6 * p.s)], l * 4);
      Q.set(t.leaves.q[k * 4], t.leaves.q[k * 4 + 1], t.leaves.q[k * 4 + 2], t.leaves.q[k * 4 + 3]).premultiply(R);
      q.set([Q.x, Q.y, Q.z, Q.w], l * 4);
      b.set(t.leaves.b.subarray(k * 4, k * 4 + 4), l * 4);
    }
    const v0 = v;
    for (let k = 0; k < t.bark.pos.length / 3; k++, v++) {
      const f = (d: Float32Array, o: Float32Array, sc: number, dx: number, dy: number, dz: number) => { const x = d[k * 3], y = d[k * 3 + 1], z = d[k * 3 + 2]; o[v * 3] = dx + (c * x + s * z) * sc; o[v * 3 + 1] = dy + y * sc; o[v * 3 + 2] = dz + (-s * x + c * z) * sc; };
      f(t.bark.pos, pos, p.s, p.x, p.y, p.z); f(t.bark.nor, nor, 1, 0, 0, 0);
      uv.set(t.bark.uv.subarray(k * 2, k * 2 + 2), v * 2); aux.set(t.bark.aux.subarray(k * 3, k * 3 + 3), v * 3);
    }
    for (let k = 0; k < t.bark.idx.length; k++) idx[i++] = t.bark.idx[k] + v0;
  }
  return { bark: { pos, nor, uv, aux, idx }, leaves: { a, q, b, count: nl } };
}

const SCRUB_LEAF: LeafLook = { top: [0.042, 0.058, 0.024], young: [0.095, 0.115, 0.045], under: [0.13, 0.142, 0.098], old: [0.24, 0.15, 0.05], gloss: 0.52 };

export function plantScrub(g: Ground, grown: TreeData[], surf: Surfaces, scene: THREE.Scene, shadows: Shadows, amount: number) {
  const r = new Rng(909);
  // ---- close range: bushes that frame the cove and tuck in behind the hut
  const spots: { x: number; y: number; z: number; yaw: number; s: number; k: number }[] = [];
  const put = (x: number, z: number, s: number) => spots.push({ x, y: g.at(x, z) - 0.04, z, yaw: r.range(0, 6.28), s, k: r.int(grown.length) });
  for (let i = 0; i < 900 && spots.length < 34 * amount; i++) {
    const x = r.range(12, 30), z = r.range(-29, 29);
    if (hutDist(x, z) < 1.7 || ROCKS.some((k) => Math.hypot(x - k.x, z - k.z) < k.r + 0.3)) continue;
    if (noise2(x / 7, z / 7, 301) < 0.05 + 0.5 * smooth(20, 12, x)) continue;
    if (spots.some((p) => Math.hypot(p.x - x, p.z - z) < 1.15)) continue;
    put(x, z, r.range(0.75, 1.45));
  }
  for (const [x, z, s] of [[HUT.x + 4.6, HUT.z - 4.9, 1.3], [HUT.x + 5.2, HUT.z + 2.4, 1.15], [7.4, 21.6, 0.9], [15.6, 6.2, 1.0], [4.2, -20.5, 1.1], [1.6, -23.5, 1.25], [9, 25.5, 1.3]] as const) put(x, z, s);
  const near = replant(grown, spots);
  const o = vec3(0, 0, 0);
  new Bark(near.bark, o, 'oak', surf, scene, shadows, 0.07, [0, 1]);
  new Leaves(near.leaves, o, scene, shadows, 0.07, SCRUB_LEAF, [0, 1, 2]);

  // ---- the hills
  // The player never leaves the cove, so detail can be chosen once by distance from it.
  const kinds = [clump(0, 190, 5), clump(1, 190, 5), clump(2, 62, 4), clump(3, 62, 4)], lists: number[][] = [[], [], [], []];
  const want = Math.round(6800 * amount), lim = 420;
  let made = 0;
  for (let i = 0; i < want * 14 && made < want; i++) {
    const rad = 27 + (lim - 27) * Math.pow(r.next(), 0.72), a = r.range(-2.6, 2.6), x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    if (Math.abs(x) > FAR / 2 - 20 || Math.abs(z) > FAR / 2 - 20 || (x < 31 && Math.abs(z) < 30)) continue;
    const y = g.at(x, z);
    if (y < 1.7) continue;
    const e = 3, sl = Math.hypot(g.at(x + e, z) - y, g.at(x, z + e) - y) / e;
    if (sl > 0.85) continue;
    const dens = fbm2(x / 34, z / 34, 3, 311) + 0.4 * noise2(x / 9, z / 9, 313) + 0.25 * smooth(0.2, 0.6, sl);
    if (dens < 0.06 + 0.25 * r.next()) continue;
    const s = (0.7 + 1.5 * r.next() ** 2) * (1 + 0.6 * smooth(60, 260, rad)) * (dens > 0.4 ? 1.35 : 1);
    made++;
    lists[r.int(2) + (rad > 95 ? 2 : 0)].push(x, y - 0.12 * s, z, s, r.range(0, 6.28), r.next(), r.range(0.75, 1.2), r.next());
  }
  kinds.forEach((geo, k) => hill(geo, lists[k], scene, shadows));
}

/** A bush made of a couple of hundred leafy tufts on a lumpy dome. */
function clump(seed: number, tufts: number, arms: number): THREE.BufferGeometry {
  const r = new Rng(77 + seed), pos: number[] = [], nor: number[] = [], ao: number[] = [], idx: number[] = [];
  for (let k = 0; k < tufts; k++) {
    const u = Math.pow(r.next(), 0.8), a = r.range(0, 6.2832), y0 = u * 1.0, q = Math.sqrt(Math.max(0, 1 - (y0 * 0.93) ** 2));
    const d = new THREE.Vector3(Math.cos(a) * q, y0 * 0.78, Math.sin(a) * q).normalize();
    const lump = 1 + 0.3 * noise3(d.x * 1.7, d.y * 1.7, d.z * 1.7, seed) + 0.12 * noise3(d.x * 4, d.y * 4, d.z * 4, seed + 1);
    const rad = lump * r.range(0.72, 1.0), c = new THREE.Vector3(d.x * rad, d.y * rad * 0.8 + 0.05, d.z * rad);
    const n = d.clone().add(new THREE.Vector3(r.gauss() * 0.3, r.gauss() * 0.3 + 0.15, r.gauss() * 0.3)).normalize();
    const t = new THREE.Vector3(0, 1, 0).cross(n).normalize().applyAxisAngle(n, r.range(0, 6.28)), b = n.clone().cross(t);
    const s = r.range(0.13, 0.25) * Math.sqrt(200 / tufts), base = pos.length / 3;
    pos.push(c.x, c.y, c.z); nor.push(n.x, n.y, n.z); ao.push(rad);
    // A ragged star: reads as leaves against the sky.
    for (let i = 0; i < arms * 2; i++) {
      const an = (i / (arms * 2)) * 6.2832, l = s * (i % 2 ? r.range(0.28, 0.45) : r.range(0.8, 1.25));
      const p = c.clone().addScaledVector(t, Math.cos(an) * l).addScaledVector(b, Math.sin(an) * l).addScaledVector(n, -0.1 * l + r.range(-0.03, 0.03));
      pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); ao.push(rad);
      idx.push(base, base + 1 + i, base + 1 + ((i + 1) % (arms * 2)));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('ao', new THREE.BufferAttribute(new Float32Array(ao), 1));
  g.setIndex(idx);
  return g;
}

function hill(geo: THREE.BufferGeometry, d: number[], scene: THREE.Scene, shadows: Shadows) {
  const g = new THREE.InstancedBufferGeometry();
  for (const [k, v] of Object.entries(geo.attributes)) g.setAttribute(k, v);
  g.setIndex(geo.index);
  const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(d), 8);
  g.setAttribute('ha', new THREE.InterleavedBufferAttribute(buf, 4, 0));
  g.setAttribute('hb', new THREE.InterleavedBufferAttribute(buf, 4, 4));
  g.instanceCount = d.length / 8;
  const vN = varyingProperty('vec3', 'hN'), vS = varyingProperty('vec4', 'hS');
  const place = () => {
    const p = attribute('position', 'vec3').toVar(), a = attribute('ha', 'vec4'), b = attribute('hb', 'vec4');
    const c = b.x.cos(), s = b.x.sin(), rot = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
    // The wind off the sea has pushed every bush over towards the land.
    const l = rot(p.mul(vec3(1.15, b.z, 0.95))).mul(a.w);
    const lean = p.y.mul(a.w).mul(0.28);
    const at = (t: N): N => a.xyz.add(l).add(vec3(lean, 0, lean.mul(-0.12))).add(vec3(swayAt(a.xz, t, b.w.mul(6), 1.6).x, 0, 0).mul(p.y.mul(0.05)));
    vN.assign(rot(attribute('normal', 'vec3')));
    vS.assign(vec4(attribute('ao', 'float'), b.y, p.y, b.w));
    return { position: at(U.time), prev: at(U.prevTime) };
  };
  const mesh = new THREE.Mesh(g, surfaceMaterial({
    name: 'hillscrub', side: THREE.DoubleSide, vertex: place,
    surface: () => {
      const deep = smoothstep(0.55, 1.05, vS.x), tone = vS.y;
      const c = mix(mix(vec3(0.028, 0.038, 0.014), vec3(0.075, 0.082, 0.032), tone), vec3(0.13, 0.112, 0.05), smoothstep(0.8, 1, vS.w).mul(0.7));
      return { albedo: c.mul(deep.mul(0.6).add(0.5)), normal: normalize(vN), rough: float(0.8), ao: pow(deep.mul(0.75).add(0.25), 1.2).mul(smoothstep(-0.1, 0.5, vS.z).mul(0.6).add(0.4)), trans: float(0.35), f0: float(0.03) };
    },
  }));
  mesh.frustumCulled = false;
  scene.add(mesh);
  const s = new THREE.Mesh(g, shadowMaterial('hillscrub', Fn(() => shadows.clip.mul(vec4(place().position, 1)))()));
  s.frustumCulled = false;
  s.userData.cascades = [3];
  shadows.scene.add(s);
}
