// Hooks for the test tools (?bench): fixed cameras, cameras that ride along, timing and debugging.
import * as THREE from 'three/webgpu';
import type { Pipeline } from '../gfx/pipeline';
import type { GpuInfo } from '../gfx/renderer';
import type { Cove } from '../world/cove';
import { SPOTS } from './spots';

interface Bench {
  ready: boolean; backend: string; adapter: string; spots: string[];
  go(name: string, hour?: number): void;
  /** Free camera: eye, target, hour, field of view. */
  look(v: number[]): void;
  /** Camera that rides along with someone: kind, index, offset ahead/up/side, hour, field of view, lift of the target. */
  follow(kind: string, i: number, v: number[]): void;
  frames(n: number): Promise<void>;
  /** Generated fragment and vertex code of a G-buffer material. */
  shader(material: string): Promise<{ fragmentShader: string | null; vertexShader: string | null }>;
  /** Starts sound and reports loudness over a few seconds. */
  sound(): Promise<unknown>;
  stats(): { calls: number; triangles: number; gpu: Record<string, number> };
}
declare global { interface Window { __drift?: Bench; __driftError?: string } }

export function installBench(cove: Cove, pipe: Pipeline, renderer: THREE.WebGPURenderer, info: GpuInfo) {
  let chase: { kind: string; i: number; v: number[] } | null = null, waiting: { n: number; res: () => void }[] = [];
  const flow = Number(new URLSearchParams(location.search).get('flow') ?? 0), cam = pipe.camera;
  const go = (name: string, at?: number) => {
    chase = null; pipe.post.focus.value = 0;
    const s = SPOTS[name], y = s.y ?? Math.max(cove.ground.at(s.x, s.z), 0) + (s.eye ?? 1.65);
    cam.position.set(s.x, y, s.z); cam.fov = s.fov ?? 62; cam.lookAt(new THREE.Vector3(...s.look)); cove.hour = at ?? s.hour;
  };
  go('cove-wide');
  window.__drift = {
    ready: true, backend: info.backend, adapter: info.adapter, spots: Object.keys(SPOTS), go,
    look: ([x, y, z, tx, ty, tz, hour, fov]) => { chase = null; pipe.post.focus.value = 0; cam.position.set(x, y, z); cam.fov = fov || 55; cam.lookAt(tx, ty, tz); cove.hour = hour; },
    follow: (kind, i, v) => { chase = { kind, i, v }; cove.hour = v[3]; cam.fov = v[4]; },
    frames: (n) => new Promise((res) => { waiting.push({ n, res }); }),
    shader: (name) => { const o = pipe.opaque.children.find((c) => ((c as THREE.Mesh).material as THREE.Material).name === name)!; renderer.setRenderTarget(pipe.gbuffer); return renderer.debug.getShaderAsync(pipe.opaque, cam, o); },
    sound: async () => {
      await cove.sound.start();
      const l: ReturnType<typeof cove.sound.level>[] = [], b: number[][] = [];
      for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 90)); l.push(cove.sound.level()); b.push(cove.sound.bands()); }
      const rms = l.map((q) => q.rms), mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
      return { state: l[39].state, rms: +mean(rms).toFixed(4), min: +Math.min(...rms).toFixed(4), max: +Math.max(...rms).toFixed(4), peak: +Math.max(...l.map((q) => q.peak)).toFixed(3), voices: Math.max(...l.map((q) => q.voices)), octavesFrom63Hz: b[0]?.map((_, i) => Math.round(mean(b.map((q) => q[i])))).join(' ') };
    },
    stats: () => ({ calls: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, gpu: { ...pipe.prof.ms } }),
  };
  return {
    flow, visitor: new URLSearchParams(location.search).has('visitor'),
    before() {
      if (!chase) return;
      const m = chase.kind === 'him' || chase.kind === 'her' ? cove.couple[chase.kind].human.pose.root : cove.life.find(chase.kind, chase.i), [a, u, s] = chase.v;
      if (!m) return;
      const p = new THREE.Vector3().setFromMatrixPosition(m), f = new THREE.Vector3(1, 0, 0).transformDirection(m), q = new THREE.Vector3(-f.z, 0, f.x);
      cam.position.copy(p).addScaledVector(f, a).addScaledVector(q, s).add(new THREE.Vector3(0, u, 0)); cam.lookAt(p.setY(p.y + (chase.v[5] ?? 0))); pipe.post.focus.value = cam.position.distanceTo(p);
    },
    after() { waiting = waiting.filter((w) => { if (--w.n > 0) return true; w.res(); return false; }); },
  };
}
