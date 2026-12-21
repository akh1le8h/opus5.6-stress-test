// Assembles the cove: generates its data, creates every system and keeps them ticking.
import * as THREE from 'three/webgpu';
import type { Quality } from '../app/quality';
import type { Renderer } from '../gfx/pass';
import type { Pipeline } from '../gfx/pipeline';
import { U } from '../gfx/frame';
import { bakeNoise } from '../gfx/noisetex';
import { ign } from '../gfx/noise';
import { project } from '../gfx/screen';
import { traceReflection } from '../gfx/ssr';
import { clamp, exp, float, If, max, mix, pow, smoothstep, sqrt, texture, vec3, vec4 } from '../gfx/tsl';
import { Pool } from '../gen/pool';
import { cached } from '../gen/cache';
import { Atmosphere } from '../sky/atmosphere';
import { Clouds } from '../sky/clouds';
import { EnvMap } from '../sky/envmap';
import { setHour } from '../sky/celestial';
import { Caustics, EXTINCT } from '../water/caustics';
import { bakeFoam } from '../water/foam';
import { WindSea } from '../water/fft';
import { Surf, swellAt } from '../water/surf';
import { Water } from '../water/water';
import { dressBeach } from './beach';
import { Soundscape } from '../audio/scape';
import { Couple } from '../life/couple';
import { Life } from '../life/life';
import { buildHeight } from './build';
import { Homestead } from '../build/homestead';
import { sowFlowers } from './flowers';
import { Grass } from './grass';
import { Floor } from './floor';
import { Ground } from './ground';
import { ROCKS, TREE } from './layout';
import { Materials } from './materials';
import type { MeshData } from './mesher';
import { Prints } from './prints';
import { drawSolids, Rocks } from './rocks';
import { plantScrub } from './scrub';
import { Solids } from './solids';
import { Surfaces } from './surfaces';
import { Terrain } from './terrain';
import { plantTree } from './tree';

export type Progress = (label: string, fraction: number) => Promise<void>;

export class Cove {
  hour = 18;
  /** Hours of the day that pass per second; 0 holds time still. */
  flow = 0;
  /** Where the visitor stands; animals and people react to it, not to a free camera. */
  readonly player = new THREE.Vector3(0, -60, 0);
  private envHour = -1;
  private lastHour = -99;
  private envWait = 0;

  private constructor(
    private readonly r: Renderer, private readonly pipe: Pipeline, readonly ground: Ground,
    private readonly atm: Atmosphere, private readonly env: EnvMap, private readonly terrain: Terrain,
    private readonly water: Water, private readonly grass: Grass, private readonly surf: Surf, private readonly sea: WindSea, private readonly caustics: Caustics, readonly prints: Prints, readonly home: Homestead, readonly life: Life, readonly couple: Couple, readonly sound: Soundscape, readonly floor: Floor, readonly solids: Solids,
  ) {
    couple.onSound = (s, at, g) => sound.act(s, at, g);
    life.gulls.onCry = (at) => sound.gull(at);
  }

  static async create(r: Renderer, pipe: Pipeline, q: Quality, progress: Progress): Promise<Cove> {
    const pool = new Pool();
    await progress('Shaping the sand', 0.02);
    const ground = new Ground(await buildHeight(pool));
    // Heavy generators run side by side while the GPU bakes textures.
    const rockArgs = ROCKS.map((s) => ({ ...s, groundY: Math.round(ground.at(s.x, s.z) * 1000) / 1000 }));
    const rockData = cached('rocks', rockArgs.map((s) => s.groundY).join(), () => Promise.all(rockArgs.map((s) => pool.run('rock', s))));
    const treeData = cached('trees', 'old', () => pool.run('oldTree', undefined));
    const catData = cached('cat', 'v1', () => pool.run('cat', undefined));
    const folkData = cached('people', 'v1', () => Promise.all([pool.run('person', 'him'), pool.run('person', 'her')]));
    const soundData = cached('sounds', 'v1', () => pool.run('sounds', undefined));
    const shrubData = cached('trees', 'shrubs', () => Promise.all([1, 2, 3].map((seed) => pool.run('shrub', { seed }))));

    await progress('Grinding stone, weaving grass', 0.15);
    ground.bake(r);
    bakeNoise(r);
    bakeFoam(r);
    const mats = new Materials(q.textureSize);
    await mats.bake(r, (d, t) => progress('Grinding stone, weaving grass', 0.15 + 0.25 * (d / t)));
    const surfaces = new Surfaces(mats);

    const atm = new Atmosphere();
    const clouds = new Clouds(atm, pipe.linZ, q.cloudSteps);
    clouds.bake(r);
    pipe.clouds = clouds;
    const env = new EnvMap(r, atm, (d) => clouds.march(d, float(0.5), 44, 4));
    const surf = new Surf(q.surfCells, q.surfCells * 2, (xz) => ground.heightAt(xz));
    const sea = new WindSea(4.2, new THREE.Vector2(0.94, -0.34), [0.55, 0.8, 0.9]);
    const caustics = new Caustics(sea, q.causticGrid);
    const prints = new Prints(surf);
    prints.history();
    const terrain = new Terrain(ground, surfaces, pipe.shadows, pipe.opaque, (xz, y) => surf.sand(xz, y), prints,
      { grid: q.terrainGrid, levels: 9, cell: q.name === 'full' ? 0.024 : 0.05 });

    const grass = new Grass(ground, pipe.shadows, pipe.opaque, q.grass);

    await progress('Splitting granite', 0.45);
    const parts: MeshData[] = await rockData;
    const rocks = new Rocks(parts, surfaces, surf, pipe.shadows, pipe.opaque);
    surf.init(r, drawSolids(r, [rocks.mesh.geometry], q.surfCells));

    await progress('Growing the old tree', 0.55);
    const tree = await treeData;
    plantTree(tree, new THREE.Vector3(TREE.x, ground.at(TREE.x, TREE.z), TREE.z), 'oak', surfaces, pipe.opaque, pipe.shadows, 0.2);

    plantScrub(ground, await shrubData, surfaces, pipe.opaque, pipe.shadows, q.clutter);
    sowFlowers(ground, pipe.opaque, pipe.shadows, q.clutter);
    dressBeach(ground, surfaces, surf, pipe.opaque, pipe.shadows, q.clutter);

    await progress('Raising the hut', 0.62);
    const home = new Homestead(surfaces, ground, env, atm, surf, pipe, clouds.detail.texture as unknown as THREE.Texture, q);
    pipe.afterShadows = () => home.update(r, U.time.value);

    const water = new Water({ lit: pipe.lit, linZ: pipe.linZ, shadows: pipe.shadows, env, surf, sea, caustics, dry: (xz) => home.boat.inside(xz) },
      { grid: q.terrainGrid, levels: 12, cell: q.name === 'full' ? 0.05 : 0.1, ssr: q.ssrSteps });
    pipe.water = water.scene;

    pipe.build(atm, env, {
      clouds: (sq) => clouds.screen(sq),
      skyOcclusion: (wp) => texture(ground.occlusion.texture, ground.mapUv(wp.xz)).level(0),
      waterLight: (wp, n) => {
        const d = surf.submersion(wp, n).toVar();
        const under = smoothstep(0.0, 0.004, d).toVar();
        const cosr = sqrt(float(1).sub(float(1).sub(U.lightDir.y.mul(U.lightDir.y)).div(1.7822)));
        const ext = vec3(...EXTINCT), deep = max(d, 0).toVar();
        const enter = float(1).sub(pow(float(1).sub(U.lightDir.y.max(0)), 5).mul(0.98).add(0.02));
        const direct = exp(ext.mul(deep.div(cosr)).negate()).mul(enter).mul(caustics.at(wp, deep));
        return { direct: mix(vec3(1), direct, under), sky: mix(vec3(1), exp(ext.mul(deep.mul(1.25)).negate()).mul(0.93), under) };
      },
      probes: { at: (p, n, v) => home.probes.at(p, n, v), inside: (p) => max(home.lamps.vox.inside(p, 1.2), home.within(p)) },
      local: (f) => home.lamps.shade(f.p, f.n, f.V, f.albedo, f.rough, f.f0, f.trans, q.lampSteps),
      reflections: (q2, wp, R, rough) => {
        const out = vec4(0).toVar();
        If(rough.lessThan(0.4), () => {
          const h = traceReflection(pipe.linZ, (_uv, p) => {
            const u = project(U.prevViewProj, vec4(p, 1)).uv;
            return texture(pipe.previous, clamp(u, 0, 1)).level(0).xyz;
          }, wp, R, ign(q2.mul(U.res).floor(), U.frame.mod(64)), { steps: q.ssrSteps, reach: 40 }).toVar();
          out.assign(vec4(h.xyz, h.w.mul(smoothstep(0.4, 0.22, rough))));
        });
        return out;
      },
    }, home.air);

    await progress('Waking the gulls', 0.68);
    const life = new Life(ground, surf, pipe, parts, await catData, q);
    const folk = await folkData, floor = new Floor(ground, parts), solids = new Solids(floor, tree.bark, 0, ground.at(TREE.x, TREE.z)), couple = new Couple(floor, home, prints, surfaces, pipe, folk[0], folk[1], q);

    // Let the sea settle into its rhythm before anyone looks.
    for (let i = 0; i < 260; i++) {
      surf.update(r, 0.1, 16);
      if (prints.pending) prints.update(r, 0.1);
      if (i % 26 === 25) await progress('Letting the tide in', 0.7 + 0.3 * (i / 260));
    }
    const sound = new Soundscape(soundData);
    await soundData;
    pool.dispose();
    return new Cove(r, pipe, ground, atm, env, terrain, water, grass, surf, sea, caustics, prints, home, life, couple, sound, floor, solids);

  }

  /** Height of the sea at a point: the swell that is rolling in. */
  tide(x: number, z: number) { return swellAt(x, z, this.surf.now); }

  /** Runs the simulations and prepares the frame. Call after the pipeline's camera uniforms are set. */
  update(dt: number) {
    const { r, pipe } = this;
    this.hour = (this.hour + dt * this.flow + 24) % 24;
    const jump = Math.abs(this.hour - this.lastHour); this.lastHour = this.hour;
    pipe.rush = Math.max(Math.min(1, Math.min(jump, 24 - jump) * 6), pipe.rush > 0.02 ? pipe.rush * 0.8 : 0);
    setHour(this.hour);
    this.terrain.clip.update(pipe.camera.position);
    this.water.update(pipe.camera.position);
    this.grass.update(pipe.camera);
    this.home.laundry.update(dt);
    this.life.update(dt, U.time.value, this.player);
    this.couple.update(dt, U.time.value, this.hour, this.player);
    const { home } = this, cam = pipe.camera;
    this.sound.update(dt, { camera: cam, night: U.night.value as number, gust: home.laundry.gust, swell: (x, z, lag) => swellAt(x, z, this.surf.now - lag), lamp: home.lamp.power, fire: home.fire.power, cooking: Math.max(0, (home.fire.power - 0.3) / 0.65), grass: this.ground.mask('B', 0, cam.position.x, cam.position.z), washing: home.laundry.hung.filter(Boolean).length });
    pipe.prof.section('sea', () => {
      this.surf.update(r, dt);
      this.sea.update(r);
      this.caustics.update(r);
      this.prints.update(r, dt);
    });
    this.atm.update(r);
    // Evening air is hazier than midday air.
    pipe.haze.density.value = 0.0006 + 0.0014 * Math.exp(-((Math.max(U.sunDir.value.y, 0) / 0.2) ** 2));
    this.envWait -= dt;
    if (Math.abs(this.envHour - this.hour) > 0.4) this.home.probes.reset();
    if (this.envHour !== this.hour && (this.envWait <= 0 || Math.abs(this.envHour - this.hour) > 0.5)) {
      this.env.update(r);
      this.envHour = this.hour;
      this.envWait = 0.25;
    }
  }
}
