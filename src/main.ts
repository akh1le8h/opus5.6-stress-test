import * as THREE from 'three/webgpu';
import { createRenderer } from './gfx/renderer';
import { Pipeline } from './gfx/pipeline';
import { FULL, PREVIEW } from './app/quality';
import { SPOTS } from './app/spots';
import { Atmosphere } from './sky/atmosphere';
import { EnvMap } from './sky/envmap';
import { setHour } from './sky/celestial';
import { Ground } from './world/ground';
import { Terrain } from './world/terrain';
import { Pool } from './gen/pool';
import { buildHeight } from './world/build';

const params = new URLSearchParams(location.search);

/** Hooks for the screenshot tool. */
interface Bench {
  ready: boolean;
  backend: string;
  adapter: string;
  spots: string[];
  go(name: string, hour?: number): void;
  frames(n: number): Promise<void>;
  stats(): { calls: number; triangles: number; gpu: Record<string, number> };
}
declare global { interface Window { __drift?: Bench } }

async function boot() {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const { renderer, info } = await createRenderer(canvas, { forceWebGL: params.get('gl') === 'webgl' });
  const quality = params.get('q') === 'preview' ? PREVIEW : FULL;

  const pool = new Pool();
  const field = await buildHeight(pool);

  const ground = new Ground(field);
  ground.bake(renderer);
  const pipe = new Pipeline(renderer, quality, params.has('bench'));
  const atm = new Atmosphere();
  const env = new EnvMap(renderer, atm, null);
  const terrain = new Terrain(ground, pipe.shadows, pipe.opaque, { grid: quality.terrainGrid, levels: 9, cell: quality.name === 'full' ? 0.05 : 0.1 });

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = innerWidth * dpr, h = innerHeight * dpr;
    renderer.setPixelRatio(1);
    renderer.setSize(Math.round(w), Math.round(h), false);
    const k = quality.scale * Math.min(1, Math.sqrt(quality.maxPixels / (w * h * quality.scale ** 2)));
    w = Math.max(2, Math.round((w * k) / 2) * 2); h = Math.max(2, Math.round((h * k) / 2) * 2);
    pipe.setSize(w, h);
    pipe.post.outRes.value.set(innerWidth * dpr, innerHeight * dpr);
  };
  pipe.build(atm, env, {});
  resize();
  addEventListener('resize', resize);

  let hour = 10, time = 0, envHour = -1;
  const go = (name: string, at?: number) => {
    const s = SPOTS[name];
    const y = s.y ?? Math.max(ground.at(s.x, s.z), 0) + (s.eye ?? 1.65);
    pipe.camera.position.set(s.x, y, s.z);
    pipe.camera.fov = s.fov ?? 62;
    pipe.camera.lookAt(new THREE.Vector3(...s.look));
    hour = at ?? s.hour;
  };
  go(params.get('spot') ?? 'aerial');

  const tick = (dt: number) => {
    time += dt;
    setHour(hour);
    pipe.begin(dt, time);
    terrain.clip.update(pipe.camera.position);
    atm.update(renderer);
    if (envHour !== hour) { env.update(renderer); envHour = hour; }
    renderer.info.reset();
    pipe.render(dt);
  };

  let waiting: { n: number; res: () => void }[] = [];
  let last = performance.now();
  renderer.info.autoReset = false;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    tick(Math.min((now - last) / 1000, 0.1));
    last = now;
    waiting = waiting.filter((w) => { if (--w.n > 0) return true; w.res(); return false; });
  });
  window.__drift = {
    ready: true, backend: info.backend, adapter: info.adapter, spots: Object.keys(SPOTS), go,
    frames: (n) => new Promise((res) => { waiting.push({ n, res }); }),
    stats: () => ({ calls: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, gpu: { ...pipe.prof.ms } }),
  };
}

boot().catch((e) => { console.error(e); (window as unknown as { __driftError: string }).__driftError = String((e as Error).stack); });
