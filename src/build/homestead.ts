// Everything the couple have built and own, assembled in place, with the light that lives in it.
import * as THREE from 'three/webgpu';
import type { Quality } from '../app/quality';
import { Lamps, type Lamp } from '../gfx/lamps';
import type { Renderer } from '../gfx/pass';
import { Probes } from '../gfx/probes';
import type { Shadows } from '../gfx/shadows';
import { abs, float, If, smoothstep, vec3, type N } from '../gfx/tsl';
import { Voxels } from '../gfx/voxels';
import type { EnvMap } from '../sky/envmap';
import type { Ground } from '../world/ground';
import { HUT } from '../world/layout';
import type { Surfaces } from '../world/surfaces';
import { furnish } from './furnish';
import { buildHut, D, solid, W } from './hut';
import { Kit, type P3 } from './kit';
import { meanAlbedo, propMesh } from './prop';

const c = Math.cos(HUT.yaw), s = Math.sin(HUT.yaw);
/** Hut frame (x east, y up from the floor, z south) to world. */
export const hutToWorld = ([x, y, z]: P3): THREE.Vector3 => new THREE.Vector3(HUT.x + c * x + s * z, HUT.floor + y, HUT.z - s * x + c * z);
/** World to hut frame, in shaders. */
export const inHut = (p: N): N => { const d = p.sub(vec3(HUT.x, HUT.floor, HUT.z)); return vec3(d.x.mul(c).sub(d.z.mul(s)), d.y, d.x.mul(s).add(d.z.mul(c))); };

export class Homestead {
  readonly lamps: Lamps;
  readonly lamp: Lamp;
  readonly lantern: Lamp;
  readonly fire: Lamp;
  readonly probes: Probes;

  constructor(s: Surfaces, ground: Ground, env: EnvMap, scene: THREE.Scene, shadows: Shadows, q: Quality) {
    const k = new Kit(1931);
    k.at([HUT.x, HUT.floor, HUT.z], HUT.yaw, () => { buildHut(k); furnish(k); });
    propMesh('hut', k, s, scene, shadows);

    const vox = new Voxels({ x0: HUT.x - 7.4, y0: 0.7, z0: HUT.z - 6.4, nx: 160, ny: 68, nz: 160, s: 0.08 });
    vox.mesh(k.pos, k.idx, meanAlbedo(k));
    // The space inside the double walls and under the shingles is solid as far as light is concerned.
    solid((x, y, z, col) => { const w = hutToWorld([x, y, z]); vox.point(w.x, w.y, w.z, col); });
    vox.ground((x, z) => ground.at(x, z), (x, z) => { const g = ground.mask('B', 0, x, z); return [0.5 - 0.42 * g, 0.44 - 0.33 * g, 0.34 - 0.3 * g]; });
    vox.finish();
    this.lamps = new Lamps(vox);
    this.lamp = this.lamps.add(hutToWorld([-1.95, 1.02, -2.1]), [1, 0.56, 0.23]);
    this.lantern = this.lamps.add(hutToWorld([-4.1, 1.78, 0.75]), [1, 0.52, 0.2]);
    this.fire = this.lamps.add(hutToWorld([1.55, 0.36, -2.95]), [1, 0.36, 0.09]);
    this.probes = new Probes(vox, this.lamps, shadows, env, [21, 8, 21], 0.62, q.probeRays);
  }

  update(r: Renderer, time: number) {
    this.lamps.update(time);
    this.probes.update(r);
  }

  /** Dust hanging in the room; it shows the beams from the windows. */
  readonly air = (p: N): { density: N; ambient: N; indoor: N } => {
    const h = inHut(p).toVar();
    const room = smoothstep(W, W - 0.15, abs(h.x)).mul(smoothstep(D, D - 0.15, abs(h.z))).mul(smoothstep(0, 0.2, h.y)).mul(smoothstep(3.7, 3.2, h.y.add(abs(h.x).mul(0.49)))).toVar();
    const amb = vec3(0).toVar();
    If(room.greaterThan(0.01), () => { amb.assign(this.probes.at(p, vec3(0, 1, 0), vec3(0)).mul(0.8)); });
    return { density: float(0.0085), ambient: amb, indoor: room };
  };
}
