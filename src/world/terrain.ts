// Ground surface: clipmap geometry and the layered ground material.
import * as THREE from 'three/webgpu';
import { float, max, mix, normalize, texture, varying, vec3, vec4, type N } from '../gfx/tsl';
import { surfaceMaterial, shadowMaterial } from '../gfx/gbuffer';
import type { Shadows } from '../gfx/shadows';
import { Clipmap } from './clipmap';
import type { Ground } from './ground';

export class Terrain {
  readonly clip: Clipmap;

  constructor(ground: Ground, shadows: Shadows, opaque: THREE.Scene, opt: { grid: number; levels: number; cell: number }) {
    this.clip = new Clipmap(opt.grid, opt.levels, opt.cell);
    const xz = this.clip.xz;
    const position = vec3(xz.x, ground.heightAt(xz), xz.y).toVar();
    const wp = varying(position) as N;
    const mat = surfaceMaterial({
      name: 'terrain',
      position,
      surface: () => {
        const q = ground.mapUv(wp.xz);
        const a = texture(ground.maskA, q), b = texture(ground.maskB, q);
        const n = ground.normal(wp.xz);
        let c: N = vec3(0.16, 0.12, 0.08);
        c = mix(c, vec3(0.075, 0.12, 0.03), b.x);
        c = mix(c, vec3(0.05, 0.06, 0.025), a.y.mul(0.8));
        c = mix(c, vec3(0.6, 0.53, 0.42), a.x);
        c = mix(c, vec3(0.2, 0.19, 0.17), a.w);
        c = mix(c, vec3(0.24, 0.21, 0.17), b.w);
        return { albedo: c, normal: n, rough: float(0.9) };
      },
    });
    for (const m of this.clip.meshes(mat)) opaque.add(m);
    const sm = shadowMaterial('terrain', shadows.clip.mul(vec4(position, 1)), THREE.DoubleSide);
    for (const m of this.clip.meshes(sm)) shadows.scene.add(m);
  }
}
void max; void normalize;
