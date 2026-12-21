// Everything the couple have built and own, assembled in place, with the light that lives in it.
import * as THREE from 'three/webgpu';
import type { Quality } from '../app/quality';
import { Lamps, type Lamp } from '../gfx/lamps';
import type { Pipeline } from '../gfx/pipeline';
import type { Renderer } from '../gfx/pass';
import { Probes } from '../gfx/probes';
import type { Shadows } from '../gfx/shadows';
import { abs, float, If, max, smoothstep, step, vec3, type N } from '../gfx/tsl';
import { Voxels } from '../gfx/voxels';
import type { Atmosphere } from '../sky/atmosphere';
import type { EnvMap } from '../sky/envmap';
import type { Surf } from '../water/surf';
import { Laundry } from '../life/laundry';
import type { Ground } from '../world/ground';
import { HUT, JETTY } from '../world/layout';
import type { Surfaces } from '../world/surfaces';
import { Afloat } from './afloat';
import { CHIMNEY, FLUE, furnish, netYard, type NetShape } from './furnish';
import { fromHut } from '../world/floor';
import { flames, glassMesh, type GlassShape, netMesh, quadGlass, Smoke, tubeGlass } from './fx';
import { buildHut, D, panes, solid, W } from './hut';
import { Kit, type P3 } from './kit';
import { meanAlbedo, propMesh } from './prop';
import { buildBoat, buildJetty, JETTY_YAW } from './waterfront';

const c = Math.cos(HUT.yaw), s = Math.sin(HUT.yaw);
/** Hut frame (x east, y up from the floor, z south) to world. */
export const hutToWorld = ([x, y, z]: P3): THREE.Vector3 => new THREE.Vector3(HUT.x + c * x + s * z, HUT.floor + y, HUT.z - s * x + c * z);
const hutDir = ([x, y, z]: P3): THREE.Vector3 => new THREE.Vector3(c * x + s * z, y, -s * x + c * z);
/** World to hut frame, in shaders. */
export const inHut = (p: N): N => { const d = p.sub(vec3(HUT.x, HUT.floor, HUT.z)); return vec3(d.x.mul(c).sub(d.z.mul(s)), d.y, d.x.mul(s).add(d.z.mul(c))); };

/** Where he sits to mend nets, in front of the porch. */
export const STOOL = fromHut(-6.62, -3.0);
const LAMP: P3 = [-1.95, 0.752, -2.08], PORCH_LANTERN: P3 = [-4.05, 1.7, 0.75], STORM: P3 = [0, 1.93, 0.1];
const GLOBE: [number, number][] = [[0.036, 0.075], [0.05, 0.1], [0.052, 0.14], [0.042, 0.185], [0.034, 0.21]];

export class Homestead {
  readonly lamps: Lamps;
  readonly lamp: Lamp;
  readonly lantern: Lamp;
  readonly fire: Lamp;
  readonly probes: Probes;
  readonly smoke: Smoke;
  readonly laundry: Laundry;
  readonly boat: Afloat;
  private readonly shadows: Shadows;

  constructor(sf: Surfaces, ground: Ground, env: EnvMap, atm: Atmosphere, surf: Surf, pipe: Pipeline, noise: THREE.Texture, q: Quality) {
    this.shadows = pipe.shadows;
    const scene = pipe.opaque, shadows = pipe.shadows, h = (x: number, z: number) => ground.at(x, z);
    const k = new Kit(1931);
    let nets: NetShape[] = [];
    k.at([HUT.x, HUT.floor, HUT.z], HUT.yaw, () => { buildHut(k); nets = furnish(k); });
    const inside = k.pos.length / 3;
    this.laundry = new Laundry(ground, k, scene, shadows);
    nets.push(netYard(k, h, fromHut, STOOL, HUT.floor));
    propMesh('hut', k, sf, scene, shadows, [0, 1, 2, 3], { lamp: true });
    netMesh(nets, hutToWorld, scene, shadows);

    // ---- the waterfront
    const wet = (p: N): N => { const v = surf.view.sample(surf.mapUv(p.xz)).level(0).x; return max(smoothstep(0.1, -0.02, p.y.sub(v)), smoothstep(0.2, 0.05, p.y).mul(0.8)); };
    const j = new Kit(77);
    j.at([JETTY.x0, 0, JETTY.z0], JETTY_YAW, () => buildJetty(j, h));
    propMesh('jetty', j, sf, scene, shadows, [0, 1, 2], { wet });
    const b = new Kit(1948);
    buildBoat(b);
    this.boat = new Afloat(surf);
    propMesh('boat', b, sf, scene, shadows, [0, 1, 2], { ride: this.boat.ride, wet: (p) => smoothstep(0.16, 0.04, p.y) });
    const post = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), JETTY_YAW).add(new THREE.Vector3(JETTY.x0, 0, JETTY.z0));
    const w = JETTY.width / 2 - 0.1;
    this.boat.line(post(8.43, JETTY.deck + 0.22, -w), [-2.05, 0.4, 0.42], scene, 0.12);
    this.boat.line(post(14.5, JETTY.deck + 0.22, -w), [2.1, 0.62, 0.02], scene, 0.1);

    // ---- light
    const vox = new Voxels({ x0: HUT.x - 7.4, y0: 0.7, z0: HUT.z - 6.4, nx: 160, ny: 68, nz: 160, s: 0.08 });
    vox.mesh(k.pos, k.idx.filter((_, i) => k.idx[i - (i % 3)] < inside), meanAlbedo(k));
    // The space inside the double walls and under the shingles is solid as far as light is concerned.
    solid((x, y, z, col) => { const p = hutToWorld([x, y, z]); vox.point(p.x, p.y, p.z, col); });
    vox.ground(h, (x, z) => { const g = ground.mask('B', 0, x, z); return [0.5 - 0.42 * g, 0.44 - 0.33 * g, 0.34 - 0.3 * g]; });
    vox.finish();
    this.lamps = new Lamps(vox, shadows);
    this.lamp = this.lamps.add(hutToWorld([LAMP[0], LAMP[1] + 0.215, LAMP[2]]), [1, 0.56, 0.23]);
    this.lamp.map = 0;
    this.lantern = this.lamps.add(hutToWorld([PORCH_LANTERN[0], PORCH_LANTERN[1] + 0.11, PORCH_LANTERN[2]]), [1, 0.52, 0.2]);
    this.lantern.map = 1;
    this.fire = this.lamps.add(hutToWorld([1.83, 0.3, -2.6]), [1, 0.36, 0.09]);
    this.probes = new Probes(vox, this.lamps, shadows, env, [21, 8, 21], 0.62, q.probeRays, {
      within: this.within,
      open: (p) => { const h = inHut(p).toVar(); return smoothstep(1.1, 0.5, abs(h.x.add(W))).mul(smoothstep(0.95, 0.55, abs(h.z.sub(0.75)))).mul(smoothstep(2.4, 2.0, h.y)); },
    });

    // ---- glass, flames, smoke
    const g: GlassShape = { pos: [], nor: [], uv: [], idx: [] };
    for (const p of panes()) quadGlass(g, hutToWorld(p.c), hutDir(p.along).multiplyScalar(p.hw), new THREE.Vector3(0, p.hh, 0), hutDir(p.n));
    tubeGlass(g, hutToWorld(LAMP), CHIMNEY);
    tubeGlass(g, hutToWorld(PORCH_LANTERN), GLOBE);
    tubeGlass(g, hutToWorld(STORM), GLOBE);
    pipe.fx.add(glassMesh(g, env, this.probes, shadows));
    const mouth = (x: number, z: number) => hutToWorld([1.83 + x, 0.155, -2.87 + z]);
    pipe.fx.add(flames([
      { at: hutToWorld([LAMP[0], LAMP[1] + 0.178, LAMP[2]]), w: 0.0115, h: 0.05, lamp: this.lamp, wild: 0.12 },
      { at: hutToWorld([PORCH_LANTERN[0], PORCH_LANTERN[1] + 0.082, PORCH_LANTERN[2]]), w: 0.0105, h: 0.042, lamp: this.lantern, wild: 0.2 },
      { at: mouth(-0.07, 0), w: 0.035, h: 0.15, lamp: this.fire, wild: 1 }, { at: mouth(0.01, -0.04), w: 0.045, h: 0.2, lamp: this.fire, wild: 1 }, { at: mouth(0.08, 0.01), w: 0.032, h: 0.13, lamp: this.fire, wild: 1 },
    ]));
    this.smoke = new Smoke(hutToWorld(FLUE), pipe.linZ2, atm, env, shadows, noise, q.smokeSteps);
    pipe.smoke = this.smoke;
  }

  update(r: Renderer, time: number) {
    this.lamps.update(time);
    for (const l of [this.lamp, this.lantern]) if (l.power > 0.001) this.shadows.renderLamp(r, l.map!, l.pos.value);
    this.probes.update(r);
  }

  /** 1 inside the room's four walls and roof. */
  readonly within = (p: N): N => { const h = inHut(p).toVar(); return step(abs(h.x), W + 0.06).mul(step(abs(h.z), D + 0.06)).mul(step(-0.05, h.y)).mul(step(h.y, float(3.94).sub(abs(h.x).mul(0.49)))); };

  /** Dust hanging in the room; it shows the beams from the windows. */
  readonly air = (p: N): { density: N; ambient: N; indoor: N } => {
    const h = inHut(p).toVar();
    const room = smoothstep(W, W - 0.15, abs(h.x)).mul(smoothstep(D, D - 0.15, abs(h.z))).mul(smoothstep(0, 0.2, h.y)).mul(smoothstep(3.7, 3.2, h.y.add(abs(h.x).mul(0.49)))).toVar();
    const amb = vec3(0).toVar();
    If(room.greaterThan(0.01), () => { amb.assign(this.probes.at(p, vec3(0, 1, 0), vec3(0)).mul(0.8)); });
    return { density: float(0.0085), ambient: amb, indoor: room };
  };
}
