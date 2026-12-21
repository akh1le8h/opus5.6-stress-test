// The big rocks: sculpted meshes with a granite, lichen, algae and barnacle material that knows the tide.
import * as THREE from 'three/webgpu';
import {
  abs, attribute, float, max, mix, normalize, pow, saturate, smoothstep, step, varying, vec2, vec3, vec4, Fn, type N,
} from '../gfx/tsl';
import { shadowMaterial, surfaceMaterial, type Surface } from '../gfx/gbuffer';
import type { Shadows } from '../gfx/shadows';
import { noiseTex } from '../gfx/noisetex';
import { worley2 } from '../gfx/noise';
import type { Surf } from '../water/surf';
import type { MeshData } from './mesher';
import { SURF } from './layout';
import { Surfaces } from './surfaces';
import { makeRT, type Renderer, type RT } from '../gfx/pass';
import type { LayerName } from './materials';

/** Joins meshes that share a material into one draw. */
export function mergeMeshes(parts: MeshData[]): THREE.BufferGeometry {
  const nv = parts.reduce((a, p) => a + p.ao.length, 0), ni = parts.reduce((a, p) => a + p.idx.length, 0);
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), ao = new Float32Array(nv), idx = new Uint32Array(ni);
  let v = 0, i = 0;
  for (const p of parts) {
    pos.set(p.pos, v * 3); nor.set(p.nor, v * 3); ao.set(p.ao, v);
    for (let k = 0; k < p.idx.length; k++) idx[i + k] = p.idx[k] + v;
    v += p.ao.length; i += p.idx.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('ao', new THREE.BufferAttribute(ao, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Projects a baked layer from three sides. Returns albedo, height, blended world-space normal offset, roughness, occlusion. */
export function triplanar(s: Surfaces, layer: LayerName, p: N, n: N, scale: number) {
  const w = pow(abs(n), vec3(5)).toVar();
  w.divAssign(w.x.add(w.y).add(w.z));
  const g = { x: Surfaces.gradients(p.zy), y: Surfaces.gradients(p.xz), z: Surfaces.gradients(p.xy) };
  const a = s.sample(layer, p.zy, g.x, scale), b = s.sample(layer, p.xz.add(vec2(3.1, 1.7)), g.y, scale), c = s.sample(layer, p.xy.add(vec2(7.3, 4.1)), g.z, scale);
  return {
    albedo: a.albedo.mul(w.x).add(b.albedo.mul(w.y)).add(c.albedo.mul(w.z)),
    h: a.h.mul(w.x).add(b.h.mul(w.y)).add(c.h.mul(w.z)),
    bump: vec3(0, a.slope.y, a.slope.x).mul(w.x).add(vec3(b.slope.x, 0, b.slope.y).mul(w.y)).add(vec3(c.slope.x, c.slope.y, 0).mul(w.z)),
    rough: a.rough.mul(w.x).add(b.rough.mul(w.y)).add(c.rough.mul(w.z)),
    ao: a.ao.mul(w.x).add(b.ao.mul(w.y)).add(c.ao.mul(w.z)),
  };
}

/** Granite with everything that grows on it between the low-water mark and the grass. */
export function rockSurface(s: Surfaces, surf: Surf, p: N, nIn: N, vao: N): Surface {
  const n = normalize(nIn).toVar();
  const t = triplanar(s, 'rock', p, n, 0.62), d = triplanar(s, 'rock', p.mul(1).add(11.3), n, 0.17);
  const macro = noiseTex(p.xz.add(p.y.mul(0.7)).div(3.1)).toVar(), mid = noiseTex(p.xz.mul(0.9).add(vec2(p.y, p.y.negate()))).toVar();
  const alb = t.albedo.mul(d.albedo.div(vec3(0.26, 0.23, 0.19)).clamp(0.45, 1.7).mul(0.55).add(0.45)).toVar();
  alb.mulAssign(macro.x.mul(0.7).add(0.62));
  // Rain streaks and sun-bleached crowns.
  alb.mulAssign(mix(vec3(0.82, 0.83, 0.85), vec3(1.14, 1.09, 1.0), smoothstep(0.1, 0.9, n.y)));
  const bump = t.bump.mul(0.8).add(d.bump.mul(0.42)).toVar();
  const rough = t.rough.toVar();
  const ao = vao.mul(t.ao).mul(d.ao.mul(0.5).add(0.5)).toVar();
  alb.mulAssign(smoothstep(0.0, 0.7, ao).mul(0.4).add(0.6));

  const y = p.y.add(mid.x.sub(0.5).mul(0.34)).add(macro.y.sub(0.5).mul(0.2)).toVar();
  // Orange and grey lichen high up, a black band where spray lands, then barnacles, then weed.
  const orange = smoothstep(0.58, 0.68, mid.y.add(macro.z.mul(0.2)).add(n.y.mul(0.08))).mul(smoothstep(0.75, 1.15, y));
  alb.assign(mix(alb, vec3(0.4, 0.2, 0.035).mul(d.h.add(0.55)), orange.mul(0.62)));
  const black = smoothstep(0.34, 0.5, y).mul(smoothstep(0.95, 0.62, y));
  alb.mulAssign(mix(vec3(1), vec3(0.4, 0.4, 0.41), black.mul(0.75)));
  const side = p.xz.add(vec2(p.y, p.y.mul(0.63)));
  const b1 = worley2(side.mul(46), vec2(4096), float(1), float(1)).toVar();
  const barn = smoothstep(0.42, 0.3, b1.x).mul(smoothstep(0.45, 0.62, mid.y.add(b1.z.mul(0.25)))).mul(smoothstep(-0.12, 0.04, y)).mul(smoothstep(0.5, 0.3, y)).toVar();
  alb.assign(mix(alb, vec3(0.5, 0.47, 0.41).mul(smoothstep(0.05, 0.16, b1.x).mul(0.75).add(0.25)), barn.mul(0.85)));
  const weed = smoothstep(0.2, 0.02, y).mul(smoothstep(0.35, 0.6, mid.x.add(n.y.mul(0.22)))).toVar();
  alb.assign(mix(alb, mix(vec3(0.03, 0.036, 0.01), vec3(0.09, 0.1, 0.022), d.h), weed.mul(0.9)));
  // Moss in shaded, level hollows away from the salt.
  const moss = smoothstep(0.5, 0.85, n.y.add(mid.z.sub(0.5).mul(0.5))).mul(smoothstep(0.7, 0.4, ao)).mul(smoothstep(1.0, 1.5, y)).mul(0.8);
  alb.assign(mix(alb, vec3(0.055, 0.075, 0.016).mul(d.h.add(0.6)), moss));

  // Wet as high as the last waves around the rock have reached.
  const out = p.xz.add(n.xz.mul(0.3));
  const v = surf.view.sample(surf.mapUv(out)).level(0), f = surf.foam.sample(surf.mapUv(out)).level(0);
  const reach = v.x.add(0.05).add(mid.x.mul(0.16));
  const splash = smoothstep(0.06, -0.05, p.y.sub(reach)).mul(smoothstep(0.55, 0.95, f.y)).mul(surf.inside(out));
  const wet = max(splash, smoothstep(0.24, 0.05, y).mul(0.85)).toVar();
  alb.assign(pow(max(alb, 1e-4), vec3(mix(float(1), float(1.18), wet))).mul(mix(float(1), float(0.62), wet)));
  rough.assign(mix(rough, mix(float(0.34), float(0.16), splash), wet));
  bump.mulAssign(mix(float(1), float(0.7), wet));
  return { albedo: alb, normal: n.add(bump), rough: saturate(rough), ao, f0: float(0.04) };
}

export class Rocks {
  readonly mesh: THREE.Mesh;
  readonly shadow: THREE.Mesh;

  constructor(parts: MeshData[], surfaces: Surfaces, surf: Surf, shadows: Shadows, opaque: THREE.Scene) {
    const g = mergeMeshes(parts);
    const p = attribute('position', 'vec3'), wp = varying(p), n = varying(attribute('normal', 'vec3')), ao = varying(attribute('ao', 'float'));
    this.mesh = new THREE.Mesh(g, surfaceMaterial({ name: 'rocks', position: p, surface: () => rockSurface(surfaces, surf, wp, n, ao) }));
    this.shadow = new THREE.Mesh(g, shadowMaterial('rocks', shadows.clip.mul(vec4(p, 1)), THREE.FrontSide));
    for (const m of [this.mesh, this.shadow]) { m.frustumCulled = false; m.matrixAutoUpdate = false; }
    opaque.add(this.mesh);
    shadows.scene.add(this.shadow);
  }
}

/** Height of solid objects seen from above, for the surf simulation. */
export function drawSolids(r: Renderer, geos: THREE.BufferGeometry[], res: number): RT {
  const rt = makeRT(res, res, { type: THREE.FloatType, format: THREE.RedFormat, filter: 'nearest', depthTexture: new THREE.DepthTexture(res, res, THREE.FloatType), name: 'solids' });
  const p = attribute('position', 'vec3'), q = p.xz.sub(vec2(SURF.x0, SURF.z0)).div(SURF.size);
  const high = saturate(p.y.add(5).div(20));
  const m = new THREE.NodeMaterial();
  m.side = THREE.DoubleSide;
  m.vertexNode = vec4(q.x.mul(2).sub(1), float(1).sub(q.y.mul(2)), r.reversedDepthBuffer ? high : high.oneMinus(), 1);
  m.fragmentNode = vec4(varying(p.y), 0, 0, 1);
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  for (const g of geos) { const o = new THREE.Mesh(g, m); o.frustumCulled = false; scene.add(o); }
  const old = r.getClearColor(new THREE.Color() as never) as unknown as THREE.Color, oa = r.getClearAlpha();
  r.setClearColor(new THREE.Color(-100, 0, 0), 1);
  r.autoClear = true;
  r.setRenderTarget(rt);
  r.render(scene, cam);
  r.autoClear = false;
  r.setClearColor(old, oa);
  return rt;
}
void step; void Fn;
