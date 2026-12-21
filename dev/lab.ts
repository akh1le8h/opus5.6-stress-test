// Development bench: each test bakes something and shows it full-screen.
import { createRenderer } from '../src/gfx/renderer';

const q = new URLSearchParams(location.search);
const w = window as unknown as { __done?: unknown; __fail?: string };

const tests: Record<string, () => Promise<{ default: (ctx: LabCtx) => Promise<unknown> }>> = {
  core: () => import('./lab-core'),
  mat: () => import('./lab-mat'),
  water: () => import('./lab-water'),
  surf: () => import('./lab-surf'),
};

export interface LabCtx {
  renderer: Awaited<ReturnType<typeof createRenderer>>['renderer'];
  q: URLSearchParams;
  backend: string;
}

try {
  const canvas = document.getElementById('c') as HTMLCanvasElement;
  const { renderer, info } = await createRenderer(canvas, { forceWebGL: q.get('gl') === 'webgl' });
  renderer.setPixelRatio(1);
  renderer.setSize(innerWidth, innerHeight, false);
  console.log(`backend ${info.backend} | ${info.adapter} | reversed depth ${renderer.reversedDepthBuffer}`);
  const mod = await tests[q.get('test') ?? 'core']();
  w.__done = (await mod.default({ renderer, q, backend: info.backend })) ?? 'done';
} catch (e) {
  w.__fail = `FAIL ${(e as Error).stack}`;
}
