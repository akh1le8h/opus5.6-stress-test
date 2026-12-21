// Grass, blade by blade. Blades live on world-anchored grids whose spacing grows with distance; only
// tiles in view are drawn. Clumps decide height, lean and colour, so the field has structure at every scale.
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cos, cross, dot, float, floor, Fn, fract, frontFacing, If, instanceIndex, int, ivec2, max, min, mix, mod, normalize, pow, select, sin,
  smoothstep, sqrt, step, texture, textureLoad, uniform, varyingProperty, vec2, vec3, vec4, type N,
} from '../gfx/tsl';
import { U } from '../gfx/frame';
import { shadowMaterial, surfaceMaterial } from '../gfx/gbuffer';
import { hash22, hash33 } from '../gfx/noise';
import { noiseLod } from '../gfx/noisetex';
import { swayAt } from '../gfx/wind';
import type { Shadows } from '../gfx/shadows';
import type { Ground } from './ground';

const TILE = 16; // blades per tile side
const MAX_TILES = 2048;

interface Ring { cell: number; from: number; to: number; segs: number; width: number; tall: number; casts: number[] }

function bladeGeometry(segs: number): THREE.InstancedBufferGeometry {
  // x: -1..1 across, y: 0..1 along. The tip is a single vertex.
  const v: number[] = [], idx: number[] = [];
  for (let i = 0; i < segs; i++) v.push(-1, i / segs, 0, 1, i / segs, 0);
  v.push(0, 1, 0);
  for (let i = 0; i < segs - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const a = (segs - 1) * 2;
  idx.push(a, a + 1, a + 2);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
  g.setIndex(idx);
  return g;
}

export class Grass {
  private readonly rings: { spec: Ring; mesh: THREE.Mesh; shadow: THREE.Mesh | null; geo: THREE.InstancedBufferGeometry; tiles: THREE.DataTexture }[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  private readonly box = new THREE.Sphere();
  private readonly cover: Uint8Array;

  constructor(private readonly ground: Ground, shadows: Shadows, opaque: THREE.Scene, density: number) {
    // Which 1 m squares have any grass at all.
    this.cover = new Uint8Array(128 * 128);
    for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
      let mx = 0;
      for (let b = 0; b < 8; b += 1) for (let a = 0; a < 8; a += 1) mx = Math.max(mx, ground.data.maskB[((j * 8 + b) * 1024 + i * 8 + a) * 4]);
      this.cover[j * 128 + i] = mx;
    }
    const k = 1 / Math.sqrt(density);
    const specs: Ring[] = [
      { cell: 0.027 * k, from: 0, to: 4.6, segs: 6, width: 1, tall: 1, casts: [0, 1] },
      { cell: 0.05 * k, from: 4.0, to: 12.5, segs: 4, width: 1.65, tall: 1, casts: [0, 1, 2] },
      { cell: 0.115 * k, from: 11, to: 32, segs: 3, width: 3.4, tall: 1.03, casts: [2] },
      { cell: 0.25 * k, from: 29, to: 74, segs: 2, width: 7.5, tall: 1.05, casts: [] },
    ];
    for (const s of specs) {
      const tiles = new THREE.DataTexture(new Float32Array(MAX_TILES * 4), 64, MAX_TILES / 64, THREE.RGBAFormat, THREE.FloatType);
      const geo = bladeGeometry(s.segs);
      const mk = (shadow: boolean) => {
        const vertex = () => this.blade(s, tiles, shadow);
        const mat = shadow
          ? shadowMaterial('grass', Fn(() => shadows.clip.mul(vec4(vertex().position, 1)))())
          : surfaceMaterial({ name: 'grass', vertex, surface: () => this.surface(s), side: THREE.DoubleSide });
        const o = new THREE.Mesh(geo, mat);
        o.frustumCulled = false;
        o.matrixAutoUpdate = false;
        o.userData.cascades = s.casts;
        return o;
      };
      const mesh = mk(false), shadow = s.casts.length ? mk(true) : null;
      opaque.add(mesh);
      if (shadow) shadows.scene.add(shadow);
      this.rings.push({ spec: s, mesh, shadow, geo, tiles });
    }
  }

  private readonly vN = varyingProperty('vec3', 'gN');
  private readonly vC = varyingProperty('vec4', 'gC'); // along, across, tone, kind
  private readonly vD = varyingProperty('vec4', 'gD'); // dryness, random, depth in sward, distance

  private blade(s: Ring, tiles: THREE.DataTexture, shadow: boolean): { position: N; prev: N } {
    const id = float(instanceIndex).toVar();
    const tile = floor(id.div(TILE * TILE)).toVar(), k = id.sub(tile.mul(TILE * TILE)).toVar();
    const org = textureLoad(tiles, ivec2(int(mod(tile, 64)), int(floor(tile.div(64))))).xy;
    const cell = org.add(vec2(mod(k, TILE), floor(k.div(TILE)))).toVar();
    const r = hash33(vec3(cell, s.cell * 1000)).toVar(), r2 = hash33(vec3(cell.add(513), s.cell * 1000)).toVar(), r3 = hash22(cell.add(77)).toVar();
    const xz = cell.add(r.xy).mul(s.cell).toVar();
    const p = attribute('position', 'vec3');
    const q = this.ground.mapUv(xz);
    const mask = texture(this.ground.maskB, q).level(0).toVar();
    const dist = xz.sub(U.camPos.xz).length().toVar();
    // Rings hand over by thinning out one while the other fills in, in random order.
    const fadeIn = s.from > 0 ? smoothstep(s.from, s.from + (s.to - s.from) * 0.18, dist) : float(1);
    const fadeOut = smoothstep(s.to, s.to - (s.to - s.from) * 0.18, dist);
    const keep = mask.x.mul(fadeIn).mul(fadeOut).sub(r2.x).toVar();
    const pos = vec3(xz.x, -50, xz.y).toVar(), prev = pos.toVar();
    If(keep.greaterThan(0), () => {
      // Clumps about 35 cm across, drawn from a slow noise and a jittered grid.
      const cg = xz.div(0.36), cc = floor(cg);
      const best = vec3(9, 0, 0).toVar();
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        const o = cc.add(vec2(i, j)).add(step(0.5, fract(cg)).sub(1));
        const h = hash22(o.add(911)), d = o.add(h).sub(cg);
        best.assign(select(dot(d, d).lessThan(best.x), vec3(dot(d, d), o), best));
      }
      const ch = hash33(vec3(best.yz, 5)).toVar(), centre = best.yz.add(hash22(best.yz.add(911))).mul(0.36);
      const big = noiseLod(xz.div(6.1), float(0)).toVar(), mid = noiseLod(xz.div(1.9), float(0)).toVar();
      // Marram tussocks on the bank's edge and in thin cover; short coastal turf elsewhere.
      const tussock = smoothstep(0.5, 0.68, mid.y.add(ch.x.sub(0.5).mul(0.35)).add(float(0.75).sub(mask.x).mul(0.22))).toVar();
      const dry = mask.y.mul(0.75).add(big.x.sub(0.5).mul(0.9)).add(ch.y.sub(0.5).mul(0.3)).toVar();
      const stalk = step(0.972, r2.y).mul(step(s.segs, 6.5)).toVar();
      const h0 = mix(float(0.085), float(0.2), big.y.mul(0.8).add(ch.z.mul(0.5)).clamp(0, 1)).mul(r2.z.mul(0.75).add(0.5));
      const h1 = mix(float(0.34), float(0.68), ch.z).mul(r2.z.mul(0.55).add(0.55));
      const tall = mix(mix(h0, h1, tussock), float(0.42).add(r3.x.mul(0.2)), stalk).mul(s.tall).mul(smoothstep(0, 0.12, keep).mul(0.55).add(0.45)).toVar();
      // Lean: away from the clump's heart, a little random, and with the prevailing wind.
      const away = xz.sub(centre).div(0.36);
      const a = r.z.mul(6.2831853);
      const dir = normalize(vec2(cos(a), sin(a)).mul(0.75).add(away.mul(mix(1.1, 2.4, tussock))).add(U.windDir.mul(0.35))).toVar();
      const arch = mix(mix(float(0.35), float(0.85), r3.y), mix(float(0.62), float(1.12), r3.y), tussock).mul(mix(float(1), float(0.3), stalk)).toVar();
      const base = vec3(xz.x, this.ground.heightAt(xz).sub(0.012), xz.y).toVar();
      const t = p.y, flex = tall.mul(mix(float(1.15), float(0.7), stalk)).toVar();

      const curve = (time: N, wantTangent: boolean) => {
        const w = swayAt(xz, time, r3.x.mul(6.28).add(ch.x.mul(3)), 2.1).toVar();
        // The tip travels along an arc: the more it is pushed over, the lower it hangs.
        const push = dir.mul(arch).add(w.mul(0.62)).toVar();
        const l = push.length().toVar();
        const th = min(l, 1.45).toVar();
        const d = push.div(max(l, 1e-3));
        const tip = vec3(d.x.mul(sin(th)), cos(th).mul(0.96), d.y.mul(sin(th))).mul(flex).toVar();
        const ctl = vec3(d.x.mul(sin(th.mul(0.32))), cos(th.mul(0.32)), d.y.mul(sin(th.mul(0.32)))).mul(flex.mul(0.6)).toVar();
        const pt = ctl.mul(t.mul(t.oneMinus()).mul(2)).add(tip.mul(t.mul(t)));
        const tan = wantTangent ? ctl.mul(t.mul(-2).add(1)).add(tip.mul(t)) : null;
        return { pt, tan };
      };
      const now = curve(U.time, true);
      const tan = normalize(now.tan as N).toVar();
      const side0 = normalize(cross(tan, vec3(dir.x, 0.001, dir.y))).toVar();
      // Blades twist along their length.
      const tw = r.x.sub(0.5).mul(1.8).mul(t).toVar();
      const nrm0 = cross(side0, tan);
      const side = side0.mul(cos(tw)).add(nrm0.mul(sin(tw))).toVar();
      const w0 = mix(mix(float(0.0021), float(0.0034), r3.y), mix(float(0.0026), float(0.0042), r3.y), tussock).mul(mix(float(1), float(0.42), stalk)).mul(s.width);
      const head = smoothstep(0.76, 0.84, t).mul(smoothstep(1.02, 0.9, t)).mul(stalk).mul(2.6);
      const wid = w0.mul(pow(max(float(1).sub(t), 0), 0.55).mul(0.75).add(smoothstep(0, 0.2, t).mul(0.25)).add(head)).toVar();
      // Keep every blade at least about a third of a pixel wide, so distant grass thins instead of flickering.
      wid.assign(max(wid, dist.mul(U.tanHalfFov).mul(U.invRes.y).mul(0.42)));
      const off = side.mul(p.x.mul(wid)).toVar();
      pos.assign(base.add(now.pt).add(off));
      if (!shadow) {
        prev.assign(base.add(curve(U.prevTime, false).pt).add(off));
        const n = normalize(cross(side, tan)).toVar();
        this.vN.assign(normalize(n.add(side.mul(p.x.mul(0.55)))));
        this.vC.assign(vec4(t, p.x, r2.y, tussock));
        this.vD.assign(vec4(dry.add(stalk.mul(0.7)), r3.x, tall, dist));
      }
    });
    return { position: pos, prev };
  }

  private surface(s: Ring) {
    const c = this.vC, d = this.vD;
    const t = c.x, dry = d.x, rnd = d.y;
    const turf = mix(vec3(0.036, 0.062, 0.013), vec3(0.098, 0.128, 0.03), t.mul(0.75).add(rnd.mul(0.35)));
    const marram = mix(vec3(0.062, 0.08, 0.032), vec3(0.155, 0.175, 0.082), t.mul(0.7).add(rnd.mul(0.35)));
    const straw = mix(vec3(0.2, 0.15, 0.072), vec3(0.4, 0.325, 0.185), t.mul(0.5).add(rnd.mul(0.5)));
    const alb = mix(turf, marram, c.w).toVar();
    // Whole blades die off, and tips go first.
    const dead = smoothstep(0.5, 0.62, c.z.mul(0.62).add(dry.mul(0.62))).toVar();
    const burnt = smoothstep(0.72, 1.0, t.add(dry.sub(0.5).mul(0.5))).mul(0.75);
    alb.assign(mix(alb, straw, max(dead.mul(0.92), burnt)));
    alb.mulAssign(mix(float(0.8), float(1.12), rnd));
    // Midrib and the pale sheath at the foot.
    alb.mulAssign(smoothstep(0, 0.5, abs(c.y)).mul(0.22).add(0.86));
    alb.assign(mix(mix(vec3(0.14, 0.125, 0.06), alb, 0.45), alb, smoothstep(0.0, 0.22, t)));
    const n = normalize(this.vN).toVar();
    const face = select(frontFacing, n, n.negate());
    // Far blades stand for many: let their normals follow the field.
    const far = smoothstep(6, 34, d.w);
    const nn = normalize(mix(face, vec3(0, 1, 0), far.mul(0.62).add(0.12)));
    // Light sinks into the sward: dark at the roots, open at the tips.
    const depth = t.mul(d.z).div(0.17).clamp(0, 1);
    const ao = mix(float(0.2), float(1), pow(depth, 0.8));
    void s; void sqrt;
    return { albedo: alb, normal: nn, rough: mix(float(0.5), float(0.85), max(far, dead.mul(0.6))), ao, trans: mix(float(0.85), float(0.45), dead), f0: float(0.034) };
  }

  /** Chooses the tiles in view. */
  update(cam: THREE.PerspectiveCamera) {
    this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m, cam.coordinateSystem, cam.reversedDepth);
    const cx = cam.position.x, cz = cam.position.z;
    for (const g of this.rings) {
      const size = g.spec.cell * TILE, data = g.tiles.image.data as Float32Array;
      const n = Math.ceil(g.spec.to / size) + 1, ox = Math.floor(cx / size), oz = Math.floor(cz / size), rad = size * 0.71;
      let k = 0;
      for (let j = -n; j <= n && k < MAX_TILES; j++) for (let i = -n; i <= n && k < MAX_TILES; i++) {
        const x = (ox + i + 0.5) * size, z = (oz + j + 0.5) * size, d = Math.hypot(x - cx, z - cz);
        if (d > g.spec.to + rad || d < g.spec.from - rad) continue;
        const ci = Math.floor(x + 64), cj = Math.floor(z + 64);
        if (ci < 1 || cj < 1 || ci > 126 || cj > 126) continue;
        if (!this.cover[cj * 128 + ci] && !(size > 1 && (this.cover[cj * 128 + ci + 1] || this.cover[cj * 128 + ci - 1] || this.cover[(cj + 1) * 128 + ci] || this.cover[(cj - 1) * 128 + ci]))) continue;
        this.box.center.set(x, this.ground.at(x, z) + 0.25, z);
        this.box.radius = rad + 0.6;
        if (!this.frustum.intersectsSphere(this.box)) continue;
        data[k * 4] = (ox + i) * TILE; data[k * 4 + 1] = (oz + j) * TILE;
        k++;
      }
      g.tiles.needsUpdate = true;
      g.geo.instanceCount = k * TILE * TILE;
      g.mesh.visible = k > 0;
      if (g.shadow) g.shadow.userData.empty = k === 0;
    }
  }
}
void uniform;
