// Keeps the boat riding the simulated water, and its mooring lines attached.
import * as THREE from 'three/webgpu';
import { attribute, cos, cross, float, floor, mix, normalize, sin, smoothstep, step, uniformArray, varyingProperty, vec2, vec3, type N } from '../gfx/tsl';
import { U } from '../gfx/frame';
import { surfaceMaterial } from '../gfx/gbuffer';
import type { Surf } from '../water/surf';
import { BOAT } from '../world/layout';
import { HULL, waterlineHalf } from './waterfront';

const f = vec2(Math.cos(BOAT.yaw), -Math.sin(BOAT.yaw)), r = vec2(Math.sin(BOAT.yaw), Math.cos(BOAT.yaw)), at0 = vec2(BOAT.x, BOAT.z);
const SHAPE = 32;

export class Afloat {
  private readonly half = uniformArray(Array.from({ length: SHAPE + 1 }, (_, i) => waterlineHalf((i / SHAPE - 0.5) * HULL.L)), 'float') as N;
  constructor(private readonly surf: Surf) {}

  /** Where the boat's centre has drifted to on its lines. */
  private centre(): N { return at0.add(f.mul(sin(U.time.mul(0.37)).mul(0.07))).add(r.mul(sin(U.time.mul(0.23).add(1)).mul(0.05))); }

  /** (heave, pitch, roll) taken from the water under bow, stern and both sides. */
  private pose(): N {
    const h = (o: N) => this.surf.view.sample(this.surf.mapUv(at0.add(o))).level(0).x;
    const a = h(f.mul(1.5)), b = h(f.mul(-1.5)), c = h(r.mul(0.55)), d = h(r.mul(-0.55));
    return vec3(a.add(b).add(c).add(d).mul(0.25), a.sub(b).div(3), c.sub(d).div(1.1).mul(0.6).add(sin(U.time.mul(0.9)).mul(0.016)));
  }

  /** Boat frame to world; `w` is 1 for points and 0 for directions. */
  readonly ride = (p: N, w: 0 | 1): N => {
    const q = this.pose().toVar(), c = this.centre();
    const l = vec3(p.x.sub(q.y.mul(p.y)), p.y.add(q.y.mul(p.x)).add(q.z.mul(p.z)), p.z.sub(q.z.mul(p.y)));
    const xz = f.mul(l.x).add(r.mul(l.z));
    return w ? vec3(xz.x.add(c.x), l.y.add(q.x), xz.y.add(c.y)) : normalize(vec3(xz.x, l.y, xz.y));
  };

  /** 1 where the hull keeps the sea out. */
  inside(xz: N): N {
    const d = xz.sub(this.centre()), x = d.dot(f), z = d.dot(r).abs(), t = x.div(HULL.L).add(0.5).toVar();
    const g = t.clamp(0, 0.999).mul(SHAPE), i = floor(g), h = mix(this.half.element(i.toInt()), this.half.element(i.toInt().add(1)), g.sub(i));
    return step(z, h.sub(0.012)).mul(step(0, t)).mul(step(t, 1));
  }

  /** A slack line from a fixed point to a point on the boat. */
  line(from: THREE.Vector3, to: [number, number, number], scene: THREE.Scene, slack: number) {
    const n = 26, seg = 7, v: number[] = [], idx: number[] = [];
    for (let i = 0; i <= n; i++) for (let j = 0; j <= seg; j++) v.push(i / n, (j / seg) * 6.2832, 0);
    for (let i = 0; i < n; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j; idx.push(a, a + 1, a + seg + 1, a + 1, a + seg + 2, a + seg + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
    g.setIndex(idx);
    const vN = varyingProperty('vec3', 'mN'), vS = varyingProperty('vec2', 'mS');
    const m = new THREE.Mesh(g, surfaceMaterial({
      name: 'mooring', side: THREE.DoubleSide,
      vertex: () => {
        const p = attribute('position', 'vec3'), a = vec3(from.x, from.y, from.z), b = this.ride(vec3(...to), 1).toVar(), s = p.x;
        const c = mix(a, b, s).sub(vec3(0, s.mul(s.oneMinus()).mul(4 * slack), 0));
        const t = normalize(b.sub(a).sub(vec3(0, float(1).sub(s.mul(2)).mul(4 * slack), 0))), x = normalize(cross(t, vec3(0, 1, 0))), y = cross(x, t);
        const n0 = x.mul(cos(p.y)).add(y.mul(sin(p.y)));
        vN.assign(n0); vS.assign(vec2(s, p.y));
        const w = c.add(n0.mul(0.011)).toVar();
        return { position: w, prev: w };
      },
      surface: () => { const l = sin(vS.x.mul(620).add(vS.y.mul(3))).mul(0.5).add(0.5); return { albedo: vec3(0.34, 0.28, 0.19).mul(l.mul(0.5).add(0.6)), normal: normalize(vN), rough: float(0.95), ao: smoothstep(0, 0.6, l).mul(0.4).add(0.6) }; },
    }));
    m.frustumCulled = false;
    scene.add(m);
  }
}
