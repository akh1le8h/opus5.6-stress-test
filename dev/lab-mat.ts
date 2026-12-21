// Shows baked materials lit by a low sun. ?only=sand,rock&zoom=1&lit=1
import { Pass } from '../src/gfx/pass';
import { LAYERS, Materials, TILE, type LayerName } from '../src/world/materials';
import { Fn, If, dot, float, int, normalize, pow, screenUV, texture, uniformArray, vec2, vec3, vec4, max, type N } from '../src/gfx/tsl';
import type { LabCtx } from './lab';

export default async function ({ renderer, q }: LabCtx) {
  const only = (q.get('only')?.split('.') ?? [...LAYERS]) as LayerName[];
  const zoom = Number(q.get('zoom') ?? 1), mode = q.get('mode') ?? 'lit';
  const m = new Materials(Number(q.get('size') ?? 2048));
  const t0 = performance.now();
  await m.bake(renderer, async () => {}, only);
  const cols = Math.ceil(Math.sqrt(only.length)), rows = Math.ceil(only.length / cols);
  const ids = uniformArray(only.map((n) => m.layer(n)), 'float') as N;
  void TILE; void If;
  new Pass('sheet', Fn(() => {
    const p = screenUV.mul(vec2(cols, rows)).toVar();
    const c = p.floor().toVar();
    const uvw = p.fract().div(zoom).toVar();
    const k = int(ids.element(int(c.x.add(c.y.mul(cols))).min(int(only.length - 1))));
    const a = texture(m.albedoH, uvw).depth(k).toVar(), n4 = texture(m.nra, uvw).depth(k).toVar();
    const alb = a.xyz.mul(a.xyz);
    const nxy = n4.xy.mul(2).sub(1);
    const n = vec3(nxy, max(float(1).sub(dot(nxy, nxy)), 0.01).sqrt());
    const L = normalize(vec3(-0.62, -0.45, 0.5));
    const expo = Number(q.get('e') ?? 1);
    const col = alb.mul(max(dot(n, L), 0).mul(vec3(2.7, 2.45, 2.1)).add(vec3(0.62, 0.72, 0.9).mul(n4.w))).mul(expo);
    const o = mode === 'albedo' ? alb : mode === 'height' ? vec3(a.w) : mode === 'ao' ? vec3(n4.w) : mode === 'rough' ? vec3(n4.z) : col;
    return vec4(pow(o.clamp(0, 1), vec3(1 / 2.2)), 1);
  })()).render(renderer, null);
  return `baked ${only.length} layers in ${Math.round(performance.now() - t0)} ms (cpu side)`;
}
