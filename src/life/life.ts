// Everything alive in the cove.
import * as THREE from 'three/webgpu';
import type { Quality } from '../app/quality';
import type { Pipeline } from '../gfx/pipeline';
import { U } from '../gfx/frame';
import { hutToWorld } from '../build/homestead';
import { W } from '../build/hut';
import type { Surf } from '../water/surf';
import type { Ground } from '../world/ground';
import { JETTY, TREE } from '../world/layout';
import { Rng } from '../world/math';
import type { MeshData } from '../world/mesher';
import type { CatData } from './catgen';
import { catMesh } from './cat';
import { Crabs, Fireflies, Flutterers, Shoals } from './critters';
import { Gulls } from './gulls';
import type { Herd } from './rig';

export class Life {
  readonly gulls: Gulls;
  private readonly crabs: Crabs;
  private readonly fish: Shoals;
  private readonly flutter: Flutterers;
  private readonly glow: Fireflies;

  constructor(ground: Ground, surf: Surf, pipe: Pipeline, rocks: MeshData[], cat: CatData, q: Quality) {
    const { opaque, shadows } = pipe, few = q.name === 'preview';
    // Level tops of the rocks, jetty posts, the ridge, and open sand.
    const crown = (k: number) => { const m = rocks[k]; let b = 0; for (let i = 0; i < m.pos.length; i += 3) if (m.nor[i + 1] > 0.86 && m.pos[i + 1] > m.pos[b + 1]) b = i; return new THREE.Vector3(m.pos[b], m.pos[b + 1] - 0.004, m.pos[b + 2]); };
    const dx = JETTY.x1 - JETTY.x0, dz = JETTY.z1 - JETTY.z0, L = Math.hypot(dx, dz), jetty = (t: number, s: number, y: number) => new THREE.Vector3(JETTY.x0 + (dx * t - dz * s) / L, y, JETTY.z0 + (dz * t + dx * s) / L);
    const sand = (x: number, z: number) => new THREE.Vector3(x, ground.at(x, z), z);
    const perches = [crown(14), sand(-3.35, -4.3), jetty(14.2, -0.35, JETTY.deck + 0.005), crown(0), crown(2), crown(8), crown(10), sand(-2.4, 5.6), hutToWorld([0, 3.965, -1.2]), hutToWorld([0, 3.965, 1.6]), crown(12), jetty(7.2, 0.3, JETTY.deck + 0.005), sand(-6.6, -12.4)];
    this.gulls = new Gulls(opaque, shadows, perches, few ? 5 : 8);
    this.crabs = new Crabs(ground, surf, opaque, shadows, few ? 5 : 11, [[-3.72, -4.78], [-3.1, -3.9], [-4.3, 1.1]]);
    this.fish = new Shoals(ground, opaque, shadows, few ? 2 : 4, few ? 9 : 15);
    const r = new Rng(71), grow: [number, number][] = [], damp: [number, number][] = [];
    for (let i = 0; i < 4000 && grow.length < 90; i++) { const x = r.range(3, 20), z = r.range(-22, 24); if (ground.mask('B', 0, x, z) > 0.5) grow.push([x, z]); }
    for (let i = 0; i < 4000 && damp.length < (few ? 26 : 60); i++) { const x = r.range(1, 24), z = r.range(-20, 25); if (ground.mask('B', 0, x, z) > 0.45 || Math.hypot(x - TREE.x + 2, z - TREE.z) < 4) damp.push([x, z]); }
    this.flutter = new Flutterers(ground, opaque, shadows, grow, few ? 4 : 9, few ? 2 : 4);
    this.glow = new Fireflies(ground, damp);
    pipe.fx.add(this.glow.mesh);
    catMesh(cat, hutToWorld([-W - 0.42, 0.348, 2.75]), 1.75, opaque, shadows, q.furShells);
  }

  /** Pose of one animal, for the test camera. */
  find(kind: string, i: number): THREE.Matrix4 | null {
    const herds = { ...this.gulls.herds, ...this.crabs.herds, ...this.fish.herds, ...this.flutter.herds } as Record<string, Herd>;
    const live = herds[kind]?.poses.filter((p) => p.visible);
    return live?.length ? live[i % live.length].root : null;
  }

  update(dt: number, time: number, player: THREE.Vector3) {
    const night = U.night.value as number;
    this.gulls.update(dt, time, player, night);
    this.crabs.update(dt, time, player);
    this.fish.update(dt, time, player);
    this.flutter.update(dt, time, player, night);
    this.glow.update(night);
  }
}
