// Sea thrift and daisies, nodding in the grass along the top of the bank.
import * as THREE from 'three/webgpu';
import { abs, float, mix, smoothstep, step, vec3 } from '../gfx/tsl';
import type { Shadows } from '../gfx/shadows';
import type { Ground } from './ground';
import { noise2, Rng, smooth } from './math';
import { gridGeometry, joinGeometry, rest, Scatter, sow } from './scatter';

/** uv.x tells the parts apart: below 1 stem and leaves, 1..2 petals, above 2 the heart. */
const tag = (g: THREE.BufferGeometry, part: number) => { const u = g.getAttribute('uv'); for (let i = 0; i < u.count; i++) u.setX(i, u.getX(i) * 0.98 + part); return g; };

function stem(r: Rng, h: number, lean: number, w: number) {
  const a = r.range(0, 6.28), dx = Math.cos(a) * lean, dz = Math.sin(a) * lean;
  const at = (t: number): [number, number, number] => [dx * t * t, h * (t - 0.1 * t * t * lean * 4), dz * t * t];
  const g = tag(gridGeometry(3, 6, (u, v) => { const p = at(v), b = u * 6.2832; return [p[0] + Math.cos(b) * w * (1 - 0.4 * v), p[1], p[2] + Math.sin(b) * w * (1 - 0.4 * v)]; }), 0);
  return { g, top: at(1), tilt: new THREE.Vector3(dx * 2, h, dz * 2).normalize() };
}

function petal(centre: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3, len: number, wid: number, cup: number) {
  const side = dir.clone().cross(up).normalize();
  return gridGeometry(2, 3, (u, v) => {
    const s = (u - 0.5) * 2, w = wid * Math.sin(Math.pow(v, 0.6) * 2.75) * (1 - 0.25 * v), lift = cup * v * v * len + 0.12 * Math.abs(s) * wid;
    const p = centre.clone().addScaledVector(dir, v * len).addScaledVector(side, s * w).addScaledVector(up, lift);
    return [p.x, p.y, p.z];
  });
}

function thrift(seed: number): THREE.BufferGeometry {
  const r = new Rng(seed), parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const s = stem(r, r.range(0.7, 1.1), r.range(0.12, 0.5), 0.011), c = new THREE.Vector3(...s.top);
    parts.push(s.g);
    for (let k = 0; k < 26; k++) {
      const y = 1 - (k + 0.5) / 18, a = k * 2.4, q = Math.sqrt(Math.max(0, 1 - y * y)), d = new THREE.Vector3(Math.cos(a) * q, y, Math.sin(a) * q).normalize();
      parts.push(tag(petal(c.clone().addScaledVector(d, 0.022), d, new THREE.Vector3(r.gauss(), r.gauss(), r.gauss()).normalize(), r.range(0.05, 0.075), 0.024, 0.3), 1));
    }
  }
  // Cushion of needle leaves.
  for (let i = 0; i < 46; i++) { const a = r.range(0, 6.28), l = r.range(0.18, 0.42), t = r.range(0.4, 1.1); parts.push(tag(petal(new THREE.Vector3(r.gauss() * 0.05, 0, r.gauss() * 0.05), new THREE.Vector3(Math.cos(a) * t, 1, Math.sin(a) * t).normalize(), new THREE.Vector3(-Math.cos(a), t, -Math.sin(a)).normalize(), l, 0.008, -0.3), 0)); }
  return joinGeometry(parts);
}

/** `head`: size of the flower against its stem; tall kinds carry small ones. */
function daisy(seed: number, head = 1): THREE.BufferGeometry {
  const r = new Rng(seed), parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const s = stem(r, r.range(0.6, 1.1), r.range(0.1, 0.45), 0.009 * (0.3 + 0.7 * head)), c = new THREE.Vector3(...s.top);
    parts.push(s.g);
    const n = s.tilt.clone().add(new THREE.Vector3(r.gauss() * 0.25 - 0.2, 0.5, r.gauss() * 0.25)).normalize();
    const x = new THREE.Vector3(1, 0, 0).cross(n).normalize(), y = n.clone().cross(x), count = 15 + r.int(5), cup = r.range(-0.15, 0.25);
    for (let k = 0; k < count; k++) { const a = (k / count) * 6.2832 + r.range(-0.08, 0.08); parts.push(tag(petal(c.clone().addScaledVector(x, Math.cos(a) * 0.03 * head).addScaledVector(y, Math.sin(a) * 0.03 * head), x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a)), n, r.range(0.085, 0.11) * head, 0.021 * head, cup), 1)); }
    parts.push(tag(gridGeometry(8, 3, (u, v) => { const a = u * 6.2832, q = Math.sin(v * 1.57) * 0.042 * head, h = Math.cos(v * 1.57) * 0.026 * head; const p = c.clone().addScaledVector(x, Math.cos(a) * q).addScaledVector(y, Math.sin(a) * q).addScaledVector(n, h); return [p.x, p.y, p.z]; }), 2));
  }
  return joinGeometry(parts);
}

export function sowFlowers(g: Ground, scene: THREE.Scene, shadows: Shadows, amount: number) {
  const r = new Rng(5150);
  const meadow = (x: number, z: number, scale: number, off: number) => g.mask('B', 0, x, z) * smooth(0.02, 0.4, noise2(x / scale, z / scale, off)) * smooth(24, 14, x);
  const kind = (name: string, geo: THREE.BufferGeometry, count: number, h: [number, number], sway: number, p: (x: number, z: number) => number, petalCol: [number, number, number][]) =>
    new Scatter(name, geo, sow(r, Math.round(count * amount), [-9, 24, -26, 26], p).map(([x, z]) => rest(g, r, x, z, r.range(...h), 0.03, 0.12)), (i) => {
      const part = i.uv.x, leaf = mix(vec3(0.05, 0.085, 0.022), vec3(0.1, 0.13, 0.045), i.t.x);
      const pet = mix(vec3(...petalCol[0]), vec3(...petalCol[1]), i.t.y).mul(mix(float(0.78), float(1.06), i.uv.y)).mul(i.t.z.mul(0.2).add(0.88));
      const c = mix(mix(leaf, pet, step(0.99, part)), vec3(0.55, 0.32, 0.02), step(1.99, part));
      return { albedo: c, normal: i.n, rough: float(0.7), ao: smoothstep(0, 0.6, i.l.y).mul(0.6).add(0.4), trans: mix(float(0.5), float(0.8), step(0.99, part)).mul(step(part, 1.99)), f0: float(0.03) };
    }, scene, shadows, { side: THREE.DoubleSide, cascades: [0, 1], sway });
  const edge = (x: number, z: number) => meadow(x, z, 5, 501) * (0.25 + g.mask('B', 2, Math.max(x - 0.8, -20), z) * 2);
  kind('thriftA', thrift(1), 130, [0.13, 0.22], 0.35, edge, [[0.52, 0.2, 0.33], [0.66, 0.36, 0.48]]);
  kind('thriftB', thrift(2), 110, [0.12, 0.2], 0.35, edge, [[0.56, 0.24, 0.38], [0.7, 0.44, 0.55]]);
  kind('daisyA', daisy(3), 260, [0.11, 0.22], 0.35, (x, z) => meadow(x, z, 4, 503), [[0.74, 0.73, 0.68], [0.78, 0.77, 0.74]]);
  kind('daisyB', daisy(4), 220, [0.1, 0.2], 0.35, (x, z) => meadow(x, z, 3.4, 504), [[0.72, 0.71, 0.66], [0.78, 0.74, 0.72]]);
  // Ox-eye daisies and campion, tall enough to look over the grass: thickest along the lip of the bank by the tree.
  const lip = (x: number, z: number) => g.mask('B', 0, x, z) * smooth(3.4, 0.8, Math.abs(z - 11.3 - 0.12 * (x - 9))) * smooth(17, 12, x) * (0.35 + 0.65 * smooth(-0.25, 0.35, noise2(x / 1.7, z / 1.7, 506)));
  const tall = (x: number, z: number) => Math.min(1, lip(x, z) + 0.12 * meadow(x, z, 5, 505));
  kind('oxeye', daisy(5, 0.5), 210, [0.4, 0.6], 0.3, tall, [[0.74, 0.73, 0.69], [0.79, 0.78, 0.75]]);
  kind('campion', daisy(6, 0.38), 120, [0.38, 0.58], 0.3, (x, z) => tall(x, z) * smooth(-0.1, 0.4, noise2(x / 2.6, z / 2.6, 507)), [[0.6, 0.17, 0.36], [0.72, 0.34, 0.52]]);
}
void abs;
