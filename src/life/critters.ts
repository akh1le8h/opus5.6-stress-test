// Crabs, small fish, butterflies, bats and fireflies.
import * as THREE from 'three/webgpu';
import { abs, attribute, cross, dot, exp, float, Fn, fract, max, min, mix, normalize, sin, smoothstep, step, uniform, varying, vec2, vec3, vec4, type N } from '../gfx/tsl';
import { U } from '../gfx/frame';
import type { Surface } from '../gfx/gbuffer';
import { noiseTex } from '../gfx/noisetex';
import type { Shadows } from '../gfx/shadows';
import type { Surf } from '../water/surf';
import type { Ground } from '../world/ground';
import { ROCKS } from '../world/layout';
import { lerp, noise2, Rng, smooth } from '../world/math';
import { Flesh, Herd, Pose, Skeleton, type Joint } from './rig';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
type P3 = [number, number, number];

// ===================================================================== crabs (+x forward, they walk along z)
const LEGS = [0, 1, 2, 3].flatMap((i) => [-1, 1].map((s) => ({ i, s, n: `${i}${s < 0 ? 'L' : 'R'}` })));
const hip = (i: number, s: number): P3 => [0.012 - i * 0.0115, 0.0195, s * 0.027], knee = (i: number, s: number): P3 => [0.024 - i * 0.0205, 0.041 - 0.002 * i, s * (0.06 - 0.002 * Math.abs(i - 1.3))], foot = (i: number, s: number): P3 => [0.036 - i * 0.031, 0.0, s * (0.09 - 0.005 * Math.abs(i - 1.3))];
const CRAB = new Skeleton([
  { name: 'body', parent: null, at: [0, 0, 0] },
  ...LEGS.flatMap(({ i, s, n }): Joint[] => [{ name: `hip${n}`, parent: 'body', at: hip(i, s) }, { name: `shin${n}`, parent: `hip${n}`, at: knee(i, s) }]),
  ...(['L', 'R'] as const).flatMap((n): Joint[] => { const s = n === 'L' ? -1 : 1; return [{ name: `arm${n}`, parent: 'body', at: [0.02, 0.02, s * 0.022] }, { name: `claw${n}`, parent: `arm${n}`, at: [0.047, 0.021, s * 0.036] }, { name: `thumb${n}`, parent: `claw${n}`, at: [0.06, 0.02, s * 0.03] }]; }),
]);

function crabFlesh(): Flesh {
  const f = new Flesh(CRAB), shell: [number, number, number, number] = [1, 1, 1, 0], pale: [number, number, number, number] = [1, 1, 1, 1];
  // Carapace: broad, domed, toothed along the front edge.
  f.grid(40, 18, (u, v) => {
    const a = u * 6.2832, q = v * Math.PI, c = Math.cos(a), s = Math.sin(a), front = Math.max(0, c), r = Math.sin(q);
    const tooth = 1 + 0.055 * front * Math.pow(Math.abs(Math.sin(a * 9)), 0.6) * Math.pow(r, 6), w = 0.036 * (1 + 0.16 * c) * tooth, l = 0.026 * tooth;
    return { p: [0.002 + c * r * l, 0.0225 + Math.cos(q) * (v < 0.5 ? 0.0125 : 0.0105) * (1 + 0.1 * Math.sin(c * 5) * r), s * r * w], c: v < 0.56 ? shell : pale, b: ['body'] };
  }, { closed: true });
  // Walking legs: flattened thigh, short wrist, dagger-like foot with a dark tip.
  for (const { i, s, n } of LEGS) {
    const a = hip(i, s), b = knee(i, s), c = foot(i, s), m = (p: P3, q: P3, t: number, up = 0): P3 => [lerp(p[0], q[0], t), lerp(p[1], q[1], t) + up, lerp(p[2], q[2], t)];
    f.limb([{ p: a, r: 0.0036, b: [`hip${n}`] }, { p: m(a, b, 0.3, 0.0012), r: 0.0053, b: [`hip${n}`] }, { p: m(a, b, 0.68, 0.0015), r: 0.0049, b: [`hip${n}`] }, { p: m(a, b, 0.9), r: 0.0036, b: [`hip${n}`] }], shell, 10, 0.66, 4);
    f.limb([{ p: m(a, b, 0.9), r: 0.0034, b: [`shin${n}`] }, { p: m(b, c, 0.1, 0.0006), r: 0.0041, b: [`shin${n}`] }, { p: m(b, c, 0.36), r: 0.0035, b: [`shin${n}`] }, { p: m(b, c, 0.46), r: 0.0026, b: [`shin${n}`] }], shell, 10, 0.72, 4);
    f.limb([{ p: m(b, c, 0.44), r: 0.0023, b: [`shin${n}`] }, { p: m(b, c, 0.58, -0.0004), r: 0.0025, b: [`shin${n}`] }, { p: m(b, c, 0.82, -0.0008), r: 0.0014, b: [`shin${n}`] }, { p: c, r: 0.0004, b: [`shin${n}`] }], [1, 1, 1, 0.3], 8, 0.8, 4);
  }
  for (const [n, s] of [['L', -1], ['R', 1]] as const) {
    const big = n === 'R' ? 1.28 : 1.04;
    f.limb([{ p: [0.017, 0.0195, s * 0.02], r: 0.0046, b: [`arm${n}`] }, { p: [0.027, 0.0225, s * 0.03], r: 0.0066, b: [`arm${n}`] }, { p: [0.036, 0.0225, s * 0.036], r: 0.0056, b: [`arm${n}`] }], shell, 12, 0.85, 4);
    f.limb([{ p: [0.037, 0.0225, s * 0.037], r: 0.0052, b: [`arm${n}`] }, { p: [0.0425, 0.0225, s * 0.0385], r: 0.0062, b: [`arm${n}`] }, { p: [0.048, 0.0212, s * 0.0368], r: 0.0046, b: [`arm${n}`] }], shell, 12, 0.9, 4);
    // Palm with the fixed finger, then the moving one.
    f.limb([{ p: [0.047, 0.021, s * 0.0368], r: 0.0044, b: [`claw${n}`] }, { p: [0.0525, 0.0208, s * 0.0352], r: 0.0092 * big, b: [`claw${n}`] }, { p: [0.0605, 0.0192, s * 0.031], r: 0.0098 * big, b: [`claw${n}`] }, { p: [0.068, 0.0162, s * 0.0258], r: 0.0062 * big, b: [`claw${n}`] }, { p: [0.0755, 0.0143, s * 0.0205], r: 0.0032 * big, b: [`claw${n}`] }, { p: [0.082, 0.0158, s * 0.0155], r: 0.0009, b: [`claw${n}`] }], [1, 1, 1, 0.15], 14, 0.6, 5);
    f.limb([{ p: [0.0605, 0.0262, s * 0.0305], r: 0.0036 * big, b: [`thumb${n}`] }, { p: [0.067, 0.0278, s * 0.0268], r: 0.0037 * big, b: [`thumb${n}`] }, { p: [0.0755, 0.0245, s * 0.0205], r: 0.0024 * big, b: [`thumb${n}`] }, { p: [0.0815, 0.0185, s * 0.0158], r: 0.0007, b: [`thumb${n}`] }], [1, 1, 1, 0.4], 10, 0.7, 5);
    f.limb([{ p: [0.025, 0.025, s * 0.0085], r: 0.0015, b: ['body'] }, { p: [0.0285, 0.0335, s * 0.0095], r: 0.0015, b: ['body'] }], shell, 8, 1, 2);
    f.grid(12, 9, (u, v) => { const a = u * 6.2832, q = v * Math.PI, r = 0.0029; return { p: [0.029 + Math.cos(a) * Math.sin(q) * r, 0.0358 + Math.cos(q) * r * 1.2, s * 0.0097 + Math.sin(a) * Math.sin(q) * r], c: [0, 0, 0, 2], b: ['body'] }; }, { closed: true });
  }
  // Mouthparts and feelers.
  for (const s of [-1, 1]) { f.limb([{ p: [0.0265, 0.012, s * 0.004], r: 0.0034, b: ['body'] }, { p: [0.0305, 0.018, s * 0.0036], r: 0.0026, b: ['body'] }], pale, 8, 0.6, 3); f.limb([{ p: [0.029, 0.026, s * 0.004], r: 0.0004, b: ['body'] }, { p: [0.04, 0.034, s * 0.011], r: 0.0002, b: ['body'] }, { p: [0.046, 0.036, s * 0.018], r: 0.00012, b: ['body'] }], shell, 5, 1, 3); }
  return f;
}

interface Crab { x: number; z: number; yaw: number; tx: number; tz: number; t: number; go: number; gait: number; speed: number; size: number; busy: number }

export class Crabs {
  private readonly herd: Herd;
  private readonly list: Crab[];
  private readonly r = new Rng(88);
  constructor(private readonly ground: Ground, surf: Surf, scene: THREE.Scene, shadows: Shadows, count: number, first: [number, number][]) {
    const r = this.r;
    this.list = Array.from({ length: count }, (_, i): Crab => { const [x, z] = first[i] ?? this.spot(); return { x, z, yaw: r.range(0, 6.28), tx: x, tz: z, t: 0, go: i < first.length ? 14 + i * 5 : r.range(1, 8), gait: r.range(0, 6), speed: 0, size: r.range(0.95, 1.6), busy: r.range(0, 9) }; });
    this.herd = new Herd('crab', crabFlesh(), this.list.map(() => new Pose(CRAB)), (i): Surface => {
      const eye = step(1.5, i.col.w), pale = step(0.8, i.col.w).mul(eye.oneMinus()), horn = step(0.05, i.col.w).mul(step(i.col.w, 0.6)), n = noiseTex(i.l.xz.mul(13).add(i.id.mul(0.37))), m = noiseTex(i.l.xz.mul(46).add(i.l.y.mul(37))), g = noiseTex(i.l.xz.mul(150).add(i.l.y.mul(120)));
      // Shore crab: olive to rust, marbled dark, with cream flecks and yellower legs and belly.
      const kind = fract(i.id.mul(0.377)), base = mix(mix(vec3(0.105, 0.1, 0.045), vec3(0.23, 0.1, 0.04), smoothstep(0.3, 0.75, kind.add(n.x.sub(0.5).mul(0.7)))), vec3(0.32, 0.2, 0.09), smoothstep(0.03, 0.07, abs(i.l.z)).mul(0.55));
      const marble = mix(base, vec3(0.028, 0.026, 0.018), smoothstep(0.47, 0.6, n.y.add(m.x.sub(0.5).mul(0.35))).mul(0.75)), fleck = mix(marble, vec3(0.5, 0.42, 0.27), smoothstep(0.63, 0.7, m.y).mul(0.65));
      const c = mix(mix(fleck, vec3(0.6, 0.5, 0.33).mul(m.x.mul(0.5).add(0.7)), pale.mul(0.9)), mix(fleck, vec3(0.42, 0.26, 0.12), 0.55), horn);
      const w = surf.sand(i.p.xz, i.p.y).film, grain = g.xyz.sub(0.5).mul(0.42).add(m.xyz.sub(0.5).mul(0.2)).mul(eye.oneMinus());
      return { albedo: mix(c.mul(g.x.mul(0.5).add(0.75)), vec3(0.012), eye), normal: normalize(i.n.add(grain)), rough: mix(mix(float(0.5), float(0.22), w), float(0.05), eye), ao: smoothstep(-0.004, 0.03, i.l.y).mul(0.55).add(0.45), trans: float(0), f0: float(0.045) };
    }, scene, shadows, { cascades: [0, 1] });
  }

  get herds() { return { crab: this.herd }; }

  /** Film mode: a crab stays at its meal in one place until it is let go or frightened. */
  wait(i: number, x: number, z: number, yaw: number) { Object.assign(this.list[i], { x, z, tx: x, tz: z, yaw, go: Infinity, t: 0, speed: 0 }); }
  free(i: number) { this.list[i].go = 0; }
  at(i: number) { const c = this.list[i]; return new THREE.Vector3(c.x, this.ground.at(c.x, c.z), c.z); }

  private spot(): [number, number] {
    for (let k = 0; k < 40; k++) { const x = this.r.range(-11, 0.5), z = this.r.range(-17, 17), y = this.ground.at(x, z); if (y > 0.1 && y < 0.72 && ROCKS.every((q) => Math.hypot(x - q.x, z - q.z) > q.r + 0.15)) return [x, z]; }
    return [-2.5, 0];
  }

  update(dt: number, time: number, player: THREE.Vector3) {
    this.list.forEach((c, i) => {
      c.t += dt;
      const dp = Math.hypot(player.x - c.x, player.z - c.z), dx = c.tx - c.x, dz = c.tz - c.z, d = Math.hypot(dx, dz), scared = c.go !== Infinity && dp < 1.5 && player.y - this.ground.at(c.x, c.z) < 3;
      if (scared) { const a = Math.atan2(c.z - player.z, c.x - player.x) + this.r.range(-0.4, 0.4), x = c.x + Math.cos(a) * 1.6, z = c.z + Math.sin(a) * 1.6; if (this.ground.at(x, z) > -0.12) { c.tx = x; c.tz = z; } c.go = 0; }
      if (d < 0.03) { if (c.t > c.go) { const [x, z] = this.spot(), k = Math.min(1, 1.8 / Math.hypot(x - c.x, z - c.z)); c.tx = lerp(c.x, x, k); c.tz = lerp(c.z, z, k); c.t = 0; c.go = this.r.range(2, 9); } }
      const want = d < 0.03 ? 0 : (scared ? 1.0 : 0.2) * Math.min(1, d * 8);
      c.speed = lerp(c.speed, want, 1 - Math.exp(-dt * 9));
      if (d > 0.03) {
        c.x += (dx / d) * c.speed * dt; c.z += (dz / d) * c.speed * dt;
        // Turn side-on to the way we are going, whichever side is nearer.
        const h = Math.atan2(-dz, dx), a = wrap(h + 1.5708 - c.yaw), b = wrap(h - 1.5708 - c.yaw);
        c.yaw += (Math.abs(a) < Math.abs(b) ? a : b) * (1 - Math.exp(-dt * 5));
      }
      const side = Math.sin(c.yaw) * dx + Math.cos(c.yaw) * dz > 0 ? 1 : -1;
      c.gait += c.speed * dt * 95 * side;
      const p = this.herd.poses[i], y = this.ground.at(c.x, c.z), n = this.ground.normalAt(c.x, c.z, new THREE.Vector3(), 0.07), moving = Math.min(1, c.speed * 9);
      p.place(new THREE.Vector3(c.x, y - 0.001 + 0.0025 * moving * Math.abs(Math.sin(c.gait * 2)), c.z), c.yaw, c.size, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n));
      p.set('body', 0.05 * Math.sin(time * 0.7 + i) * (1 - moving), 0, 0.03 * Math.sin(time * 1.1 + i * 2));
      for (const { i: k, s, n: nm } of LEGS) {
        const ph = c.gait + k * 1.7 + (s > 0 ? 3.1416 : 0) * (k % 2 ? 1 : 0.8), reach = Math.sin(ph) * moving, lift = Math.max(0, Math.cos(ph)) * moving;
        p.set(`hip${nm}`, -s * (lift * 0.32) + reach * 0.2, 0.05 * Math.sin(time * 0.5 + k + i) * (1 - moving), 0);
        p.set(`shin${nm}`, -s * (lift * -0.28) + reach * 0.24, 0, 0);
      }
      // Picking at the sand and passing morsels up, one claw after the other.
      const pick = (o: number) => Math.pow(Math.max(0, Math.sin(time * 1.3 + c.busy + o)), 2) * (1 - moving);
      for (const [nm, s, o] of [['L', -1, 0], ['R', 1, 3.1]] as const) { const q = pick(o); p.set(`arm${nm}`, 0, s * (0.15 + 0.3 * q), 0.12 - 0.25 * q + 0.35 * moving); p.set(`claw${nm}`, 0, s * (0.2 + 0.75 * q), -0.15 + 0.55 * q); p.set(`thumb${nm}`, 0, 0, 0.28 * Math.max(0, Math.sin(time * 2.6 + c.busy + o)) * (0.3 + 0.7 * q)); }
    });
    this.herd.commit();
  }
}

// ===================================================================== fish
const FISH = new Skeleton([{ name: 'body', parent: null, at: [0.01, 0, 0] }, { name: 'mid', parent: 'body', at: [-0.008, 0, 0] }, { name: 'tail', parent: 'mid', at: [-0.03, 0, 0] }]);
function fishFlesh(): Flesh {
  const f = new Flesh(FISH), bone = (x: number): [string, string, number] => (x > -0.02 ? ['body', 'mid', smooth(-0.02, 0.006, x)] : ['mid', 'tail', smooth(-0.04, -0.02, x)]);
  const S: [number, number, number][] = [[0.045, 0.001, 0.001], [0.04, 0.005, 0.0036], [0.026, 0.0095, 0.006], [0.008, 0.0115, 0.0066], [-0.012, 0.009, 0.005], [-0.028, 0.0052, 0.0028], [-0.038, 0.0036, 0.0016]];
  f.grid(14, 26, (u, v) => { const x = lerp(0.045, -0.038, v), i = Math.max(0, S.findIndex((s) => s[0] <= x) - 1), a = S[i], b = S[Math.min(i + 1, S.length - 1)], k = b === a ? 0 : (a[0] - x) / (a[0] - b[0]), q = u * 6.2832; return { p: [x, Math.sin(q) * lerp(a[1], b[1], k), Math.cos(q) * lerp(a[2], b[2], k)], c: [1, 1, 1, 0], b: bone(x) }; }, { closed: true });
  for (const s of [1, -1]) {
    f.grid(6, 6, (u, v) => { const q = (u - 0.5) * 2; return { p: [-0.036 - v * (0.012 + 0.012 * Math.abs(q)), q * (0.003 + v * 0.0115), s * 0.0002], c: [1, 1, 1, 1], b: ['tail'] }; }, { flip: s < 0 });
    f.grid(6, 3, (u, v) => ({ p: [0.012 - u * 0.028 - v * 0.004, 0.0108 - u * 0.0035 + v * 0.0065 * Math.sin(u * 2.4 + 0.5), s * 0.0002], c: [1, 1, 1, 1], b: bone(0.012 - u * 0.028) }), { flip: s > 0 });
  }
  return f;
}
interface Fish { p: THREE.Vector3; v: THREE.Vector3; school: number; ph: number; size: number; yaw: number }
export class Shoals {
  private readonly herd: Herd;
  private readonly fish: Fish[] = [];
  private readonly heads: THREE.Vector3[];
  constructor(private readonly ground: Ground, scene: THREE.Scene, shadows: Shadows, schools: number, per: number) {
    const r = new Rng(404), starts: P3[] = [[-8.6, -0.4, -7.2], [-9.6, -0.4, 1.8], [-8.9, -0.4, -10.8], [-12.5, -0.6, 9]];
    this.heads = starts.slice(0, schools).map((s) => new THREE.Vector3(...s));
    this.heads.forEach((h, s) => { for (let i = 0; i < per; i++) this.fish.push({ p: h.clone().add(new THREE.Vector3(r.range(-0.6, 0.6), r.range(-0.08, 0.08), r.range(-0.6, 0.6))), v: new THREE.Vector3(r.range(-0.2, 0.2), 0, r.range(-0.2, 0.2)), school: s, ph: r.range(0, 6), size: r.range(0.85, 1.7), yaw: 0 }); });
    this.herd = new Herd('fish', fishFlesh(), this.fish.map(() => new Pose(FISH)), (i): Surface => {
      const y = i.l.y.div(0.0115), fin = i.col.w, back = smoothstep(0.1, 0.6, y), scale = sin(i.l.x.mul(2600)).mul(sin(i.l.y.mul(2300))).mul(0.5).add(0.5);
      const eye = smoothstep(0.0026, 0.0018, vec2(i.l.x.sub(0.0335), i.l.y.sub(0.0022)).length()).mul(fin.oneMinus());
      const bars = smoothstep(0.35, 0.65, sin(i.l.x.mul(430)).mul(0.5).add(0.5)).mul(smoothstep(-0.2, 0.4, y)).mul(0.5);
      const c = mix(mix(vec3(0.52, 0.52, 0.48), vec3(0.075, 0.095, 0.085), back), vec3(0.06, 0.07, 0.06), bars);
      return { albedo: mix(mix(c, vec3(0.3, 0.27, 0.18), fin.mul(0.7)), vec3(0.01), eye), normal: normalize(i.n.add(vec3(scale.sub(0.5).mul(0.25)))), rough: mix(float(0.28), float(0.6), fin), ao: float(1), trans: fin.mul(1.4), f0: mix(float(0.22), float(0.04), max(back, fin)) };
    }, scene, shadows, { side: THREE.DoubleSide, cascades: [0, 1] });
  }
  get herds() { return { fish: this.herd }; }

  update(dt: number, time: number, player: THREE.Vector3) {
    const a = new THREE.Vector3(), d = new THREE.Vector3();
    this.heads.forEach((h, s) => { const t = time * 0.09 + s * 2.1; h.x = [-8.4, -9.6, -10.6, -13][s] + 1.7 * Math.sin(t * 1.3) + 0.6 * Math.sin(t * 3.1); h.z = [-6.2, 2.2, -11.4, 9][s] + 2.4 * Math.cos(t) + 0.8 * Math.sin(t * 2.3); });
    this.fish.forEach((f, i) => {
      a.copy(this.heads[f.school]).sub(f.p); a.y = 0; a.clampLength(0, 1).multiplyScalar(0.7);
      for (let j = this.fish.length; j-- > 0;) { const o = this.fish[j]; if (j === i || o.school !== f.school) continue; d.copy(f.p).sub(o.p); const l = d.length(); if (l < 0.13) a.addScaledVector(d, 1.6 / Math.max(l, 0.02) * 0.12); else if (l < 0.5) a.addScaledVector(o.v, 0.05); }
      d.set(f.p.x - player.x, 0, f.p.z - player.z); const pl = d.length(); if (pl < 1.9) a.addScaledVector(d, (4.2 * (1.9 - pl)) / Math.max(pl, 0.05));
      a.x += 0.35 * noise2(f.p.x * 1.3 + time * 0.3, f.p.z * 1.3, f.school); a.z += 0.35 * noise2(f.p.z * 1.3, f.p.x * 1.3 + time * 0.3, f.school + 9);
      const g = this.ground.at(f.p.x, f.p.z);
      if (g > -0.34) { const n = this.ground.normalAt(f.p.x, f.p.z, new THREE.Vector3(), 0.4); a.addScaledVector(new THREE.Vector3(n.x, 0, n.z), 22 * (g + 0.4)); }
      f.v.addScaledVector(a, dt * 1.6); f.v.multiplyScalar(Math.exp(-dt * 0.9)); f.v.y = 0;
      const sp = f.v.length(); if (sp < 0.09) f.v.multiplyScalar(0.09 / Math.max(sp, 1e-3)); f.v.clampLength(0.05, 1.3);
      f.p.addScaledVector(f.v, dt);
      const top = -0.09, bed = this.ground.at(f.p.x, f.p.z) + 0.07, y = lerp(bed, top, 0.42 + 0.22 * Math.sin(time * 0.4 + f.ph));
      f.p.y = lerp(f.p.y, Math.min(y, top), 1 - Math.exp(-dt * 2));
      const yaw = Math.atan2(-f.v.z, f.v.x); f.yaw += wrap(yaw - f.yaw) * (1 - Math.exp(-dt * 8)); f.ph += dt * (5 + sp * 26);
      const p = this.herd.poses[i], w = Math.min(0.5, 0.16 + sp * 0.4);
      p.visible = bed < top;
      p.place(f.p, f.yaw, f.size); p.set('body', 0, 0.3 * w * Math.sin(f.ph), 0).set('mid', 0, -w * Math.sin(f.ph - 0.9), 0).set('tail', 0, -1.5 * w * Math.sin(f.ph - 1.9), 0);
    });
    this.herd.commit();
  }
}

// ===================================================================== butterflies and bats
const FLUTTER = new Skeleton([{ name: 'body', parent: null, at: [0, 0, 0] }, { name: 'L', parent: 'body', at: [0, 0.002, -0.0018] }, { name: 'R', parent: 'body', at: [0, 0.002, 0.0018] }]);
function butterflyFlesh(): Flesh {
  const f = new Flesh(FLUTTER);
  f.limb([[-0.013, 0.0008], [-0.008, 0.0017], [0, 0.0019], [0.006, 0.0021], [0.009, 0.0016], [0.012, 0.0006]].map(([x, r]) => ({ p: [x, 0, 0] as P3, r, b: ['body'] as [string] })), [0.06, 0.045, 0.03, 0], 7);
  for (const s of [-1, 1]) f.limb([{ p: [0.011, 0.001, s * 0.0006], r: 0.0002, b: ['body'] }, { p: [0.02, 0.005, s * 0.006], r: 0.0003, b: ['body'] }], [0.03, 0.025, 0.02, 0], 4);
  for (const [n, s] of [['L', -1], ['R', 1]] as const) for (const top of [1, -1]) {
    f.grid(26, 8, (u, v) => { const a = lerp(1.05, -0.12, u), r = 0.03 * Math.pow(Math.sin(Math.PI * (0.13 + 0.8 * u)), 0.3) * (1.06 - 0.24 * u) * (1 - 0.04 * Math.abs(Math.sin(u * 15))); return { p: [0.003 + Math.sin(a) * r * v, 0.0022 + top * 0.0001, s * (0.0014 + Math.cos(a) * r * v)], c: [1, u, v, 1], b: [n] }; }, { flip: (s > 0) !== (top > 0) });
    f.grid(24, 7, (u, v) => { const a = lerp(0.1, -1.25, u), r = 0.0225 * Math.pow(Math.sin(Math.PI * (0.16 + 0.74 * u)), 0.28) * (1 - 0.05 * Math.abs(Math.sin(u * 14))); return { p: [-0.002 + Math.sin(a) * r * v, 0.0016 + top * 0.0001, s * (0.0012 + Math.cos(a) * r * v)], c: [2, u, v, 1], b: [n] }; }, { flip: (s > 0) !== (top > 0) });
  }
  return f;
}
const BATS = new Skeleton([{ name: 'body', parent: null, at: [0, 0, 0] }, ...(['L', 'R'] as const).flatMap((n): Joint[] => { const s = n === 'L' ? -1 : 1; return [{ name: `arm${n}`, parent: 'body', at: [0.01, 0.004, s * 0.01] }, { name: `hand${n}`, parent: `arm${n}`, at: [0.024, 0.004, s * 0.075] }]; })]);
function batFlesh(): Flesh {
  const f = new Flesh(BATS), fur: [number, number, number, number] = [0.05, 0.036, 0.026, 0];
  f.limb([[-0.034, 0.004], [-0.022, 0.0095], [0, 0.0125], [0.014, 0.0105], [0.024, 0.009], [0.034, 0.0075], [0.041, 0.0035]].map(([x, r]) => ({ p: [x, 0, 0] as P3, r, b: ['body'] as [string] })), fur, 10);
  for (const s of [-1, 1]) f.limb([{ p: [0.029, 0.006, s * 0.004], r: 0.0045, b: ['body'] }, { p: [0.031, 0.018, s * 0.008], r: 0.0012, b: ['body'] }], fur, 6, 0.4);
  for (const [n, s] of [['L', -1], ['R', 1]] as const) for (const top of [1, -1]) f.grid(24, 7, (u, v) => {
    const z = lerp(0.008, 0.165, u), lead = u < 0.45 ? lerp(0.012, 0.03, u / 0.45) : lerp(0.03, -0.03, Math.pow((u - 0.45) / 0.55, 1.4)), scallop = Math.abs(Math.sin(u * Math.PI * 4)), trail = lerp(-0.045, -0.034, u) + 0.016 * Math.pow(scallop, 0.7) * (1 - u * 0.5);
    return { p: [lerp(lead, Math.min(trail, lead - 0.001), v), 0.004 + top * 0.0004 + 0.004 * Math.sin(v * 3), s * z], c: [0.035, 0.026, 0.022, 1], b: [`hand${n}`, `arm${n}`, smooth(0.055, 0.095, z)] };
  }, { flip: (s > 0) !== (top > 0) });
  return f;
}

export class Flutterers {
  private readonly day: Herd;
  private readonly night: Herd;
  private readonly b: { p: THREE.Vector3; to: THREE.Vector3; t: number; rest: number; ph: number; yaw: number; size: number }[];
  constructor(private readonly ground: Ground, scene: THREE.Scene, shadows: Shadows, private readonly blooms: [number, number][], count: number, bats: number) {
    const r = this.r;
    this.b = Array.from({ length: count }, () => { const [x, z] = r.pick(blooms), y = ground.at(x, z); return { p: new THREE.Vector3(x, y + 0.6, z), to: new THREE.Vector3(x, y + 0.5, z), t: 0, rest: 0, ph: r.range(0, 9), yaw: r.range(0, 6), size: r.range(0.85, 1.25) }; });
    this.day = new Herd('butterfly', butterflyFlesh(), this.b.map(() => new Pose(FLUTTER)), (i): Surface => {
      const w = i.col.w, fore = step(i.col.x, 1.5), u = i.col.y, v = i.col.z, kind = i.id.mod(3), vein = smoothstep(0.08, 0.02, abs(fract(u.mul(7)).sub(0.5))).mul(0.5);
      const rim = smoothstep(0.8, 0.9, v.add(noiseTex(vec2(u.mul(2), kind)).x.mul(0.08))), dots = smoothstep(0.075, 0.05, vec2(fract(u.mul(7)).sub(0.5).mul(0.24), v.sub(0.92)).length());
      const patchy = smoothstep(0.24, 0.14, vec2(u.sub(0.32), v.sub(0.62)).length()).mul(fore);
      // Painted lady, chalkhill blue, white.
      const lady = mix(mix(vec3(0.56, 0.2, 0.045), vec3(0.03, 0.022, 0.018), max(rim, max(patchy, vein))), vec3(0.72, 0.68, 0.6), dots);
      const blue = mix(mix(vec3(0.2, 0.33, 0.55), vec3(0.06, 0.07, 0.09), max(rim, vein.mul(0.6))), vec3(0.7), smoothstep(0.95, 0.98, v));
      const white = mix(vec3(0.72, 0.71, 0.63), vec3(0.07, 0.065, 0.06), max(smoothstep(0.86, 0.94, v.sub(u.mul(0.3))).mul(fore), patchy.mul(0.8)));
      const c = mix(mix(lady, blue, step(0.5, kind)), white, step(1.5, kind));
      return { albedo: mix(i.col.xyz, c, w), normal: i.n, rough: float(0.72), ao: float(1), trans: w.mul(1.55), f0: float(0.035) };
    }, scene, shadows, { side: THREE.DoubleSide, cascades: [0] });
    this.night = new Herd('bat', batFlesh(), Array.from({ length: bats }, () => new Pose(BATS)), (i): Surface => ({ albedo: i.col.xyz, normal: i.n, rough: float(0.8), ao: float(1), trans: i.col.w.mul(1.3), f0: float(0.03) }), scene, shadows, { side: THREE.DoubleSide, cascades: [1, 2] });
  }
  private readonly r = new Rng(616);
  get herds() { return { butterfly: this.day, bat: this.night }; }

  update(dt: number, time: number, player: THREE.Vector3, night: number) {
    const r = this.r;
    this.b.forEach((b, i) => {
      const p = this.day.poses[i];
      p.visible = night < 0.25;
      b.t += dt;
      if (b.rest > 0) {
        b.rest -= dt;
        if (b.p.distanceTo(player) < 1.0) b.rest = 0;
      } else {
        const d = b.to.clone().sub(b.p), l = d.length();
        if (l < 0.05 || b.t > 7) {
          if (l < 0.06 && r.next() < 0.75) b.rest = r.range(3, 12);
          const near = this.blooms.filter(([x, z]) => Math.hypot(x - b.p.x, z - b.p.z) < 4.5), [x, z] = r.pick(near.length ? near : this.blooms);
          b.to.set(x + r.range(-0.05, 0.05), this.ground.at(x, z) + r.range(0.12, 0.2), z + r.range(-0.05, 0.05)); b.t = 0;
        }
        // Bobbing, wandering flight that still gets there.
        const far = Math.min(1, l * 1.2), w = new THREE.Vector3(Math.sin(time * 2.3 + b.ph) + Math.sin(time * 5.1 + b.ph * 2) * 0.6, Math.sin(time * 7.7 + b.ph) * 0.9 + 0.55, Math.cos(time * 1.9 + b.ph * 1.7) + Math.sin(time * 4.3 + b.ph) * 0.6).multiplyScalar(0.55 * far);
        b.p.addScaledVector(d.clampLength(0, 1).multiplyScalar(0.85 / Math.max(0.3, d.length())).add(w), dt);
        b.p.y = Math.max(b.p.y, this.ground.at(b.p.x, b.p.z) + 0.1);
        b.yaw += wrap(Math.atan2(-(b.to.z - b.p.z) - w.z, b.to.x - b.p.x + w.x) - b.yaw) * (1 - Math.exp(-dt * 5));
      }
      const at = b.rest > 0 ? 0.62 + 0.55 * Math.sin(time * 1.1 + b.ph) : 0.25 + 1.05 * Math.sin(time * 62 * 0.75 + b.ph * 7);
      p.place(b.p, b.yaw, b.size); p.set('body', 0, 0, 0.15); p.set('L', at, 0, 0); p.set('R', -at, 0, 0);
    });
    this.day.commit();
    this.night.poses.forEach((p, i) => {
      p.visible = night > 0.55;
      const t = time * (0.62 + i * 0.06) + i * 9.1, f = (q: number) => new THREE.Vector3(2.5 + 9 * Math.sin(q * 0.71 + i) + 2.4 * Math.sin(q * 2.9), 5.2 + 1.7 * Math.sin(q * 1.3 + i * 2) + 0.8 * Math.sin(q * 4.1), 3 + 11 * Math.cos(q * 0.53 + i * 1.7) + 2.2 * Math.cos(q * 3.3));
      const a = f(t), b = f(t + 0.03), v = b.sub(a), beat = time * 58 + i * 2, w = Math.sin(beat), k = Math.sin(beat - 1.0);
      p.place(a.add(new THREE.Vector3(0, -w * 0.02, 0)), Math.atan2(-v.z, v.x), 1.25); p.set('body', 0.35 * Math.sin(t * 2.9), 0, Math.atan2(v.y, Math.hypot(v.x, v.z)) * 0.7, 'YZX');
      for (const [n, z] of [['L', 1], ['R', -1]] as const) { p.set(`arm${n}`, z * (0.12 + w * 0.75), z * 0.15 * w, 0); p.set(`hand${n}`, z * (0.1 + k * 0.7), 0, 0); }
    });
    this.night.commit();
  }
}

// ===================================================================== fireflies
export class Fireflies {
  readonly mesh: THREE.Mesh;
  private readonly on = uniform(0) as N;
  constructor(ground: Ground, spots: [number, number][]) {
    const g = new THREE.InstancedBufferGeometry(), r = new Rng(9);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 1, 3, 2]);
    g.setAttribute('ff', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap(([x, z]) => [x, ground.at(x, z) + r.range(0.25, 1.5), z, r.range(0, 100)])), 4));
    g.instanceCount = spots.length;
    const p = attribute('position', 'vec3').xy, a = attribute('ff', 'vec4'), s = a.w, t = U.time;
    const c = a.xyz.add(vec3(sin(t.mul(0.31).add(s)).mul(0.9).add(sin(t.mul(0.83).add(s.mul(2))).mul(0.35)), sin(t.mul(0.47).add(s.mul(1.7))).mul(0.32), sin(t.mul(0.27).add(s.mul(3.1))).mul(0.9).add(sin(t.mul(0.71).add(s.mul(0.7))).mul(0.35)))).toVar();
    const view = normalize(U.camPos.sub(c)), x = normalize(cross(vec3(0, 1, 0), view)), y = cross(view, x), dist = c.sub(U.camPos).length();
    // Never thinner than a pixel or so; the glow, not the size, carries it.
    const size = max(float(0.034), dist.mul(U.tanHalfFov).mul(U.invRes.y).mul(5));
    const blink = smoothstep(0.35, 1.0, sin(t.mul(1.35).add(s.mul(5)))).mul(smoothstep(-0.2, 0.6, sin(t.mul(0.41).add(s.mul(9)))));
    const q = varying(p), k = varying(blink.mul(this.on).mul(float(0.0025).div(size.mul(size)).min(1)));
    const m = new THREE.NodeMaterial();
    m.fog = false; m.lights = false; m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
    m.vertexNode = U.viewProj.mul(vec4(c.add(x.mul(p.x.mul(size))).add(y.mul(p.y.mul(size))), 1));
    m.fragmentNode = Fn(() => { const d = dot(q, q); return vec4(vec3(0.62, 1.0, 0.16).mul(exp(d.mul(-26)).mul(3.2).add(exp(d.mul(-5)).mul(0.1)).mul(smoothstep(1, 0.6, d))).mul(k), 0); })();
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 8;
  }
  update(night: number) { this.on.value = smooth(0.55, 0.95, night); this.mesh.visible = night > 0.5; }
}
void min;
