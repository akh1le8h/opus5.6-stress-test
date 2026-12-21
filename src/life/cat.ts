// The cat asleep on its cushion: breathing, an ear that flicks, a tail tip that dreams.
import * as THREE from 'three/webgpu';
import { attribute, max, normalize, pow, sin, vec3, type N } from '../gfx/tsl';
import { U } from '../gfx/frame';
import type { Shadows } from '../gfx/shadows';
import type { CatData } from './catgen';
import { furMesh } from './fur';

export function catMesh(d: CatData, at: THREE.Vector3, yaw: number, scene: THREE.Scene, shadows: Shadows, shells: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw), turn = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
  const place = (hair: N, old: boolean): N => {
    const p = attribute('position', 'vec3'), n = attribute('normal', 'vec3'), rig = attribute('rig', 'vec4'), t = old ? U.prevTime : U.time;
    const breath = sin(t.mul(1.55)).mul(0.5).add(sin(t.mul(3.1).sub(0.6)).mul(0.12)).mul(rig.x).mul(0.0036);
    const jolt = (rate: number, o: number): N => pow(max(sin(t.mul(rate).add(o)), 0), 40).mul(sin(t.mul(34)));
    const off = n.mul(breath).add(vec3(0.6, 0, 0.8).mul(jolt(0.37, 0).mul(rig.y).add(jolt(0.29, 2).mul(rig.z)).mul(0.0042)));
    const curl = sin(t.mul(0.8)).mul(0.5).add(jolt(0.23, 4).mul(0.6)).mul(rig.w).mul(rig.w).mul(0.011);
    return turn(p.add(off).add(vec3(0, curl.abs(), 0)).add(normalize(vec3(p.x, 0, p.z)).mul(curl)).add(hair)).add(vec3(at.x, at.y, at.z));
  };
  return furMesh('cat', d, { place, turn, spacing: 0.00105, shells, extra: { rig: [d.rig, 4] } }, scene, shadows);
}
