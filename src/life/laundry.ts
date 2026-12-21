// Washing on the line: each piece is a small cloth simulation, pegged at the top and pushed by the same gusts
// that move the grass.
import * as THREE from 'three/webgpu';
import { abs, attribute, float, Fn, fract, max, min, mix, normalize, select, smoothstep, step, varyingProperty, vec2, vec3, vec4, type N } from '../gfx/tsl';
import { shadowMaterial, surfaceMaterial } from '../gfx/gbuffer';
import { noiseTex } from '../gfx/noisetex';
import type { Shadows } from '../gfx/shadows';
import { U } from '../gfx/frame';
import { K, Kit, type P3 } from '../build/kit';
import type { Ground } from '../world/ground';
import { LAUNDRY } from '../world/layout';

const NX = 12, NY = 14, PER = (NX + 1) * (NY + 1);
/** kind: 0 sheet, 1 shirt, 2 trousers, 3 towel, 4 dress */
interface Item { kind: number; at: number; w: number; h: number; hue: number }
const ITEMS: Item[] = [
  { kind: 0, at: 1.02, w: 1.45, h: 1.12, hue: 0 }, { kind: 1, at: 2.3, w: 0.82, h: 0.74, hue: 1 }, { kind: 2, at: 3.14, w: 0.5, h: 0.98, hue: 2 },
  { kind: 3, at: 3.86, w: 0.56, h: 0.78, hue: 3 }, { kind: 4, at: 4.72, w: 0.78, h: 1.08, hue: 4 }, { kind: 3, at: 5.52, w: 0.5, h: 0.66, hue: 5 },
];

export class Laundry {
  readonly count = ITEMS.length;
  /** Which pieces are on the line. */
  readonly hung: boolean[] = ITEMS.map(() => true);
  private readonly p: Float32Array;
  private readonly o: Float32Array;
  private readonly last: Float32Array;
  private readonly nor: Float32Array;
  private readonly aPos: THREE.BufferAttribute;
  private readonly aPrev: THREE.BufferAttribute;
  private readonly aNor: THREE.BufferAttribute;
  private readonly A: THREE.Vector3;
  private readonly dir: THREE.Vector3;
  private readonly len: number;
  private acc = 0;
  private t = 0;

  constructor(ground: Ground, kit: Kit, scene: THREE.Scene, shadows: Shadows) {
    const { x0, z0, x1, z1 } = LAUNDRY, ya = ground.at(x0, z0), yb = ground.at(x1, z1);
    this.A = new THREE.Vector3(x0, ya + 2.0, z0);
    const B = new THREE.Vector3(x1, yb + 1.96, z1);
    this.len = this.A.distanceTo(B);
    this.dir = B.clone().sub(this.A).normalize();
    // Posts with a crosspiece, stays, and the line itself.
    const wood = { kind: K.wood, grime: 0.5 } as const, rope = { kind: K.rope, col: [0.62, 0.57, 0.46] as P3 };
    for (const [x, y, z, s] of [[x0, ya, z0, -1], [x1, yb, z1, 1]] as const) {
      kit.tube([[x + s * 0.09, y - 0.4, z], [x + s * 0.04, y + 1, z + 0.01], [x, y + 2.06, z]], (t) => 0.047 - 0.008 * t, wood, 11, 0.1);
      kit.tube([[x, y + 1.95, z], [x + s * 0.75, y - 0.02, z + s * 0.12]], 0.007, rope, 6);
    }
    kit.tube(Array.from({ length: 41 }, (_, i): P3 => { const q = this.on((i / 40) * this.len); return [q.x, q.y, q.z]; }), 0.0055, rope, 6);
    ITEMS.forEach((it) => [-0.46, it.w > 0.7 ? 0 : 0.46, 0.46].forEach((s) => { const q = this.on(it.at + s * it.w); kit.board([q.x, q.y + 0.035, q.z], [q.x, q.y - 0.045, q.z], [this.dir.z, 0, -this.dir.x], 0.011, 0.014, { kind: K.wood, col: [1.2, 1.1, 0.9] }, { rough: 0 }); }));

    const n = ITEMS.length * PER;
    this.p = new Float32Array(n * 3); this.o = new Float32Array(n * 3); this.last = new Float32Array(n * 3); this.nor = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2), info = new Float32Array(n * 4), idx: number[] = [];
    ITEMS.forEach((it, k) => {
      for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
        const v = k * PER + j * (NX + 1) + i, q = this.on(it.at + (i / NX - 0.5) * it.w);
        this.p.set([q.x + 0.01 * Math.sin(i * 2.1 + k), q.y - (j / NY) * it.h, q.z + 0.012 * Math.cos(i * 1.7 + j)], v * 3);
        uv.set([i / NX, j / NY], v * 2); info.set([it.kind, it.hue, it.w, it.h], v * 4);
        if (i < NX && j < NY) { const a = v, b = v + 1, c = v + NX + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      }
    });
    this.o.set(this.p); this.last.set(this.p);
    const g = new THREE.BufferGeometry(), dyn = (a: Float32Array) => { const t = new THREE.BufferAttribute(a as Float32Array<ArrayBuffer>, 3); t.setUsage(THREE.DynamicDrawUsage); return t; };
    this.aPos = dyn(this.p); this.aPrev = dyn(this.last); this.aNor = dyn(this.nor);
    g.setAttribute('position', this.aPos); g.setAttribute('prev', this.aPrev); g.setAttribute('normal', this.aNor);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('info', new THREE.BufferAttribute(info, 4)); g.setIndex(idx);
    const vN = varyingProperty('vec3', 'cN'), vU = varyingProperty('vec2', 'cU'), vI = varyingProperty('vec4', 'cI');
    const pass = () => { vN.assign(attribute('normal', 'vec3')); vU.assign(attribute('uv', 'vec2')); vI.assign(attribute('info', 'vec4')); };
    const shape = (): N => {
      const x = abs(vU.x.sub(0.5)).mul(2).toVar(), y = vU.y.toVar(), k = vI.x;
      const shirt = max(step(x, 0.56), step(y, float(0.3).add(x.sub(0.56).mul(0.25))).mul(step(x.mul(0.35), y.add(0.14)))).mul(step(0.04, y.add(smoothstep(0.24, 0.1, x).mul(-0.09))));
      const legs = step(x, float(0.86).sub(y.mul(0.16)).add(smoothstep(0.3, 0, y).mul(0.1))).mul(max(step(y, 0.34), step(float(0.05).add(y.sub(0.34).mul(0.12)), x)));
      const dress = step(x, mix(float(0.42), float(0.98), smoothstep(0.2, 1, y))).mul(step(smoothstep(0.3, 0.12, x).mul(0.12), y));
      return select(k.lessThan(0.5), float(1), select(k.lessThan(1.5), shirt, select(k.lessThan(2.5), legs, select(k.lessThan(3.5), float(1), dress))));
    };
    const mesh = new THREE.Mesh(g, surfaceMaterial({
      name: 'laundry', side: THREE.DoubleSide, vertex: () => { pass(); return { position: attribute('position', 'vec3'), prev: attribute('prev', 'vec3') }; }, alpha: shape(),
      surface: () => {
        const h = vI.y, m = vU.mul(vI.zw).toVar(), at = (k: number): N => step(k - 0.5, h).mul(step(h, k + 0.49));
        const stripe = (v: N, w: number): N => smoothstep(0.42, 0.5, abs(fract(v.div(w)).sub(0.5)).mul(2));
        let c: N = vec3(0.74, 0.72, 0.66);
        c = mix(c, mix(vec3(0.5, 0.56, 0.58), vec3(0.13, 0.22, 0.3), stripe(m.x, 0.035)), at(1));
        c = mix(c, vec3(0.13, 0.15, 0.17), at(2));
        c = mix(c, mix(vec3(0.68, 0.63, 0.52), vec3(0.5, 0.16, 0.1), max(stripe(m.y, 0.3), 0).mul(step(0.75, fract(m.y.mul(2))))), at(3));
        const dots = smoothstep(0.24, 0.18, fract(m.mul(24)).sub(0.5).length());
        c = mix(c, mix(vec3(0.44, 0.15, 0.12), vec3(0.72, 0.64, 0.52), dots.mul(0.85)), at(4));
        c = mix(c, mix(vec3(0.6, 0.6, 0.55), vec3(0.2, 0.3, 0.24), max(stripe(m.x, 0.08), stripe(m.y, 0.08)).mul(0.55)), at(5));
        const hem = min(min(vU.x, vU.x.oneMinus()).mul(vI.z), min(vU.y, vU.y.oneMinus()).mul(vI.w));
        c = c.mul(noiseTex(m.mul(1.7)).x.mul(0.1).add(0.94)).mul(smoothstep(0.0, 0.006, abs(hem.sub(0.018))).mul(0.18).add(0.82));
        return { albedo: c, normal: normalize(vN.add(noiseTex(m.mul(2.6)).xyy.sub(0.5).mul(vec3(0.12, 0, 0.12)))), rough: float(0.95), ao: float(1), trans: mix(float(1.7), float(1.15), at(2)), f0: float(0.03) };
      },
    }));
    const sm = new THREE.Mesh(g, shadowMaterial('laundry', Fn(() => { pass(); return shadows.clip.mul(vec4(attribute('position', 'vec3'), 1)); })(), THREE.DoubleSide, shape()));
    for (const m of [mesh, sm]) m.frustumCulled = false;
    sm.userData.cascades = [0, 1, 2];
    scene.add(mesh); shadows.scene.add(sm);
    for (let i = 0; i < 90; i++) this.step(1 / 60);
  }

  /** Point on the sagging line, `d` metres from its first post. */
  on(d: number): THREE.Vector3 {
    const s = d / this.len;
    return this.A.clone().addScaledVector(this.dir, d).add(new THREE.Vector3(0, -0.13 * 4 * s * (1 - s), 0));
  }

  /** Strength of the last gust, 0..1.4. */
  gust = 0;

  /** Distance of piece `i` along the line. */
  where(i: number) { return ITEMS[i].at; }

  /** Where someone stands to reach piece `i`. */
  spot(i: number): THREE.Vector3 { const q = this.on(ITEMS[i].at); return new THREE.Vector3(q.x + this.dir.z * 0.42, 0, q.z - this.dir.x * 0.42); }

  private step(dt: number) {
    const { p, o } = this, w = U.windDir.value as THREE.Vector2, S = U.wind.value as number;
    this.t += dt;
    for (let k = 0; k < ITEMS.length; k++) {
      const it = ITEMS[k], b = k * PER, dx = it.w / NX, dy = it.h / NY, at = (i: number, j: number) => (b + j * (NX + 1) + i) * 3;
      // Gusts arrive one piece after another.
      const tt = this.t - it.at * 0.13, gust = S * (0.55 + 0.9 * Math.max(0, Math.sin(tt * 0.61) * Math.sin(tt * 0.23 + 1.3)) + 0.35 * Math.sin(tt * 1.9) * Math.sin(tt * 0.83));
      const heavy = it.kind === 2 ? 0.5 : 1;
      if (k === 0) this.gust = Math.max(0, gust / Math.max(S, 1e-3)) * 0.85;
      for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
        const v = at(i, j), pinned = j === 0;
        if (pinned) { const q = this.on(it.at + (i / NX - 0.5) * it.w); p[v] = q.x; p[v + 1] = q.y - 0.02 * Math.abs(Math.sin((i / NX) * Math.PI * (it.w > 0.7 ? 2 : 1))); p[v + 2] = q.z; continue; }
        const l = at(Math.max(i - 1, 0), j), r = at(Math.min(i + 1, NX), j), u = at(i, j - 1), d = at(i, Math.min(j + 1, NY));
        const ax = p[r] - p[l], ay = p[r + 1] - p[l + 1], az = p[r + 2] - p[l + 2], cx = p[d] - p[u], cy = p[d + 1] - p[u + 1], cz = p[d + 2] - p[u + 2];
        let nx = ay * cz - az * cy, ny = az * cx - ax * cz, nz = ax * cy - ay * cx;
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        const vx = (p[v] - o[v]) / dt, vy = (p[v + 1] - o[v + 1]) / dt, vz = (p[v + 2] - o[v + 2]) / dt;
        const turb = 1 + 0.5 * Math.sin(i * 0.9 + j * 0.7 - tt * 7) , wx = w.x * gust * 7.5 * turb - vx, wy = 0.5 * gust * turb - vy, wz = w.y * gust * 7.5 * turb - vz;
        const f = (wx * nx + wy * ny + wz * nz) * 2.6 * heavy;
        const X = p[v], Y = p[v + 1], Z = p[v + 2];
        p[v] += (X - o[v]) * 0.988 + nx * f * dt * dt; p[v + 1] += (Y - o[v + 1]) * 0.988 + (ny * f - 9.81) * dt * dt; p[v + 2] += (Z - o[v + 2]) * 0.988 + nz * f * dt * dt;
        o[v] = X; o[v + 1] = Y; o[v + 2] = Z;
      }
      const link = (a: number, c: number, L: number, fixA: boolean, k0: number) => {
        const x = p[c] - p[a], y = p[c + 1] - p[a + 1], z = p[c + 2] - p[a + 2], l = Math.hypot(x, y, z) || 1e-6, e = ((l - L) / l) * k0, s = fixA ? 1 : 0.5;
        p[c] -= x * e * s; p[c + 1] -= y * e * s; p[c + 2] -= z * e * s;
        if (!fixA) { p[a] += x * e * 0.5; p[a + 1] += y * e * 0.5; p[a + 2] += z * e * 0.5; }
      };
      const diag = Math.hypot(dx, dy);
      for (let q = 0; q < 6; q++) for (let j = 1; j <= NY; j++) for (let i = 0; i <= NX; i++) {
        link(at(i, j - 1), at(i, j), dy, j === 1, 1);
        if (i) link(at(i - 1, j), at(i, j), dx, false, 1);
        if (i) link(at(i - 1, j - 1), at(i, j), diag, j === 1, 0.35);
        if (i < NX) link(at(i + 1, j - 1), at(i, j), diag, j === 1, 0.35);
      }
    }
  }

  update(dt: number) {
    this.last.set(this.p);
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= 1 / 90) { this.step(1 / 90); this.acc -= 1 / 90; }
    const { p, nor } = this;
    for (let k = 0; k < ITEMS.length; k++) for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
      const at = (a: number, c: number) => (k * PER + Math.max(0, Math.min(NY, c)) * (NX + 1) + Math.max(0, Math.min(NX, a))) * 3, v = at(i, j);
      const l = at(i - 1, j), r = at(i + 1, j), u = at(i, j - 1), d = at(i, j + 1);
      const ax = p[r] - p[l], ay = p[r + 1] - p[l + 1], az = p[r + 2] - p[l + 2], cx = p[d] - p[u], cy = p[d + 1] - p[u + 1], cz = p[d + 2] - p[u + 2];
      const nx = ay * cz - az * cy, ny = az * cx - ax * cz, nz = ax * cy - ay * cx, n = Math.hypot(nx, ny, nz) || 1;
      nor[v] = -nx / n; nor[v + 1] = -ny / n; nor[v + 2] = -nz / n;
    }
    // Pieces that have been taken in fold away to nothing.
    this.hung.forEach((h, k) => { if (!h) for (let v = k * PER; v < (k + 1) * PER; v++) { const q = k * PER * 3; p[v * 3] = p[q]; p[v * 3 + 1] = -60; p[v * 3 + 2] = p[q + 2]; this.o[v * 3 + 1] = -60; } });
    this.aPos.needsUpdate = this.aPrev.needsUpdate = this.aNor.needsUpdate = true;
  }

  /** Puts a piece back on the line, hanging straight. */
  hang(i: number) {
    if (this.hung[i]) return;
    this.hung[i] = true;
    const it = ITEMS[i];
    for (let j = 0; j <= NY; j++) for (let a = 0; a <= NX; a++) { const v = (i * PER + j * (NX + 1) + a) * 3, q = this.on(it.at + (a / NX - 0.5) * it.w); this.p.set([q.x, q.y - (j / NY) * it.h, q.z], v); this.o.set([q.x, q.y - (j / NY) * it.h, q.z], v); }
  }
}
void vec2;
