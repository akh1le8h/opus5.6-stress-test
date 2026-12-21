import * as THREE from 'three/webgpu';
import { createRenderer } from './gfx/renderer';
import { Pipeline } from './gfx/pipeline';
import { FULL, PREVIEW } from './app/quality';
import { SPOTS } from './app/spots';
import { Cove } from './world/cove';

const params = new URLSearchParams(location.search);

/** Hooks for the screenshot tool. */
interface Bench {
  ready: boolean;
  backend: string;
  adapter: string;
  spots: string[];
  go(name: string, hour?: number): void;
  /** Free camera: eye, target, hour, field of view. */
  look(v: number[]): void;
  frames(n: number): Promise<void>;
  /** Generated fragment and vertex code of a G-buffer material, for debugging. */
  shader(material: string): Promise<{ fragmentShader: string | null; vertexShader: string | null }>;
  stats(): { calls: number; triangles: number; gpu: Record<string, number> };
}
declare global { interface Window { __drift?: Bench; __driftError?: string } }

async function boot() {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const { renderer, info } = await createRenderer(canvas, { forceWebGL: params.get('gl') === 'webgl' });
  const quality = params.get('q') === 'preview' ? PREVIEW : FULL;
  const pipe = new Pipeline(renderer, quality, params.has('bench'));
  const cove = await Cove.create(renderer, pipe, quality, () => new Promise((res) => setTimeout(res)));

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
  resize();
  addEventListener('resize', resize);

  const go = (name: string, at?: number) => {
    const s = SPOTS[name];
    const y = s.y ?? Math.max(cove.ground.at(s.x, s.z), 0) + (s.eye ?? 1.65);
    pipe.camera.position.set(s.x, y, s.z);
    pipe.camera.fov = s.fov ?? 62;
    pipe.camera.lookAt(new THREE.Vector3(...s.look));
    cove.hour = at ?? s.hour;
  };
  go(params.get('spot') ?? 'cove-wide');

  let time = 0, last = performance.now();
  let waiting: { n: number; res: () => void }[] = [];
  renderer.info.autoReset = false;
  renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    time += dt;
    pipe.begin(dt, time);
    cove.update(dt);
    renderer.info.reset();
    pipe.render(dt);
    waiting = waiting.filter((w) => { if (--w.n > 0) return true; w.res(); return false; });
  });
  window.__drift = {
    ready: true, backend: info.backend, adapter: info.adapter, spots: Object.keys(SPOTS), go,
    look: ([x, y, z, tx, ty, tz, hour, fov]) => {
      pipe.camera.position.set(x, y, z);
      pipe.camera.fov = fov || 55;
      pipe.camera.lookAt(tx, ty, tz);
      cove.hour = hour;
    },
    frames: (n) => new Promise((res) => { waiting.push({ n, res }); }),
    shader: (name) => {
      const o = pipe.opaque.children.find((c) => ((c as THREE.Mesh).material as THREE.Material).name === name)!;
      renderer.setRenderTarget(pipe.gbuffer);
      return renderer.debug.getShaderAsync(pipe.opaque, pipe.camera, o);
    },
    stats: () => ({ calls: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, gpu: { ...pipe.prof.ms } }),
  };
}

boot().catch((e) => { console.error(e); window.__driftError = String((e as Error).stack); });
