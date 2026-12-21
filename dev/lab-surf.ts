// Runs the surf simulation and shows water depth, foam and wetness from above, plus conservation figures.
import * as THREE from 'three/webgpu';
import { Pass } from '../src/gfx/pass';
import { Surf } from '../src/water/surf';
import { Pool } from '../src/gen/pool';
import { buildHeight } from '../src/world/build';
import { Ground } from '../src/world/ground';
import { Fn, float, mix, normalize, screenUV, select, vec2, vec3, vec4, max } from '../src/gfx/tsl';
import type { LabCtx } from './lab';

export default async function ({ renderer, q }: LabCtx) {
  const ground = new Ground(await buildHeight(new Pool()));
  const s = new Surf(512, 1024, (xz) => ground.heightAt(xz));
  s.init(renderer, null);
  const secs = Number(q.get('t') ?? 20), log: string[] = [];
  const probe = async () => {
    const st = (s as unknown as { tA: { value: THREE.Texture }; rt: THREE.RenderTarget[] });
    const rt = st.rt.find((x) => x.texture === st.tA.value)!;
    const d = await renderer.readRenderTargetPixelsAsync(rt as never, 0, 0, 512, 512) as unknown as Float32Array;
    let vol = 0, mx = 0, bad = 0, run = -9;
    for (let i = 0; i < d.length; i += 4) {
      const h = d[i];
      if (!Number.isFinite(h)) { bad++; continue; }
      vol += h; if (h > 1e-3) { mx = Math.max(mx, Math.hypot(d[i + 1], d[i + 2]) / Math.max(h, 0.01)); if (d[i + 3] < 1.2) run = Math.max(run, d[i + 3]); }
    }
    return `vol ${(vol * s.cell ** 2).toFixed(1)} m3, max speed ${mx.toFixed(2)} m/s, highest wet sand ${run.toFixed(2)} m, bad ${bad}`;
  };
  log.push('t=0 ' + await probe());
  const t0 = performance.now();
  for (let i = 0; i < secs * 30; i++) { s.update(renderer, 1 / 30, 16); if (i % 60 === 0) await renderer.backend.device?.queue.onSubmittedWorkDone(); }
  log.push(`t=${secs} ` + await probe(), `wall ${(performance.now() - t0).toFixed(0)} ms`);
  new Pass('show', Fn(() => {
    const p = screenUV;
    const v = s.view.sample(p).level(0).toVar(), f = s.foam.sample(p).level(0).toVar();
    const g = ground.heightAt(p.mul(54).add(vec2(-48, -27)));
    const n = normalize(vec3(v.y.negate(), 1, v.z.negate()));
    const l = max(n.dot(normalize(vec3(-0.7, 0.6, 0.35))), 0);
    const sand = mix(vec3(0.75, 0.66, 0.5), vec3(0.42, 0.35, 0.26), f.y).mul(select(g.greaterThan(0.9), float(0.8), float(1)));
    const water = mix(vec3(0.35, 0.72, 0.7), vec3(0.03, 0.22, 0.34), v.w.div(2.4).clamp(0, 1)).mul(l.mul(1.5));
    const c = mix(sand, water, v.w.greaterThan(0.003).select(v.w.mul(6).clamp(0.35, 1), 0));
    return vec4(mix(c, vec3(1), f.x.clamp(0, 1).mul(0.9)), 1);
  })()).render(renderer, null);
  return log.join('\n');
}
