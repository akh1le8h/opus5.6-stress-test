// The small warm lights of the hut: oil lamp, porch lantern, stove fire.
import * as THREE from 'three/webgpu';
import { dot, float, If, max, normalize, saturate, screenCoordinate, uniform, vec3, type N } from './tsl';
import type { Voxels } from './voxels';
import type { Shadows } from './shadows';
import { ign } from './noise';
import { ggx } from './brdf';
import { hash33 } from './noise';
import { U } from './frame';

export interface Lamp { pos: N; color: N; /** index of its shadow map, if it has one */ map?: number; /** current strength, 0 when out */ power: number; base: THREE.Color }

export class Lamps {
  readonly list: Lamp[] = [];
  /** Sum of all lamp power, so shaders can skip the work by day. */
  readonly any = uniform(0) as N;

  constructor(readonly vox: Voxels, private readonly shadows: Shadows) {}

  add(pos: THREE.Vector3, color: [number, number, number]): Lamp {
    const l: Lamp = { pos: uniform(pos), color: uniform(new THREE.Color(0, 0, 0)), power: 0, base: new THREE.Color(...color) };
    this.list.push(l);
    return l;
  }

  /** Flames breathe: slow drift plus the odd shiver. */
  update(time: number) {
    let sum = 0;
    this.list.forEach((l, i) => {
      const t = time + i * 37.7, f = 1 + 0.06 * Math.sin(t * 7.3) * Math.sin(t * 2.9) + 0.05 * Math.sin(t * 13.1 + 1) * Math.max(0, Math.sin(t * 0.7)) + 0.03 * Math.sin(t * 23);
      const p = l.power * f;
      (l.color.value as THREE.Color).copy(l.base).multiplyScalar(p);
      sum += p;
    });
    this.any.value = sum;
  }

  /** Light arriving at a point, divided by pi, without surface albedo; for the probes. */
  irradiance(p: N, n: N, steps: number): N {
    const s = vec3(0).toVar();
    If(this.any.greaterThan(1e-5), () => {
      for (const l of this.list) {
        const d = l.pos.sub(p).toVar(), d2 = dot(d, d).toVar(), nl = saturate(dot(n, normalize(d))).toVar();
        If(nl.greaterThan(0).and(max(l.color.x, 0).greaterThan(1e-5)).and(d2.lessThan(64)), () => {
          s.addAssign(l.color.mul(nl).div(d2.add(0.03)).mul(1 / Math.PI).mul(this.vox.visible(p.add(n.mul(0.1)), l.pos, steps)));
        });
      }
    });
    return s;
  }

  /** Diffuse and glossy light on a visible surface. */
  shade(p: N, n: N, V: N, albedo: N, rough: N, f0: N, trans: N, steps: number): N {
    const s = vec3(0).toVar();
    If(this.any.greaterThan(1e-5), () => {
      const j = hash33(p.mul(911).add(U.frame.mod(61))).sub(0.5).mul(0.09).toVar();
      for (const l of this.list) {
        const d = l.pos.sub(p).toVar(), d2 = dot(d, d).toVar(), L = normalize(d).toVar(), raw = dot(n, L).toVar();
        If(l.color.x.greaterThan(1e-5).and(d2.lessThan(140)).and(raw.greaterThan(0).or(trans.greaterThan(0.02))), () => {
          // Jittering both ends turns the blocky voxel shadow into the soft edge a flame throws.
          const v = l.map !== undefined ? this.shadows.lamp(l.map, p, n, ign(screenCoordinate.xy.floor(), U.frame.mod(64))) : this.vox.visible(p.add(n.mul(0.11)).add(j.mul(0.5)), l.pos.add(j), steps);
          const nl = saturate(raw), H = normalize(L.add(V)), a = max(rough.mul(rough), 0.01);
          const spec = f0.add(f0.oneMinus().mul(saturate(float(1).sub(dot(V, H))).pow(5))).mul(ggx(saturate(dot(n, H)), saturate(dot(n, V)).max(0.05), max(nl, 0.02), a)).min(24);
          const through = albedo.mul(trans).mul(saturate(raw.negate())).mul(0.6);
          s.addAssign(l.color.mul(albedo.mul(nl).mul(1 / Math.PI).add(spec.mul(nl)).add(through.mul(1 / Math.PI))).div(d2.add(0.03)).mul(v));
        });
      }
    });
    return s;
  }
}
