// See-through and glowing things: old window glass, lamp chimneys, flames, nets and chimney smoke.
import * as THREE from 'three/webgpu';
import {
  abs, attribute, clamp, cross, dot, exp, float, floor, Fn, fract, If, int, ivec2, length, Loop, max, min, mix, normalize, pow, reflect, saturate, screenCoordinate, sin,
  smoothstep, sqrt, step, texture3D, textureLoad, uniform, uv, varying, vec2, vec3, vec4, type N,
} from '../gfx/tsl';
import { U } from '../gfx/frame';
import { ggx, luminance } from '../gfx/brdf';
import { hash21, ign } from '../gfx/noise';
import { noiseTex } from '../gfx/noisetex';
import { Pass, type Renderer, type RT } from '../gfx/pass';
import { isSky, viewRay } from '../gfx/screen';
import { shadowMaterial, surfaceMaterial } from '../gfx/gbuffer';
import type { Probes } from '../gfx/probes';
import type { Shadows } from '../gfx/shadows';
import type { Atmosphere } from '../sky/atmosphere';
import type { EnvMap } from '../sky/envmap';
import type { NetShape } from './furnish';
import type { Lamp } from '../gfx/lamps';

function forward(name: string, frag: N, clip: N, additive: boolean): THREE.NodeMaterial {
  const m = new THREE.NodeMaterial();
  m.name = name; m.fog = false; m.lights = false; m.side = THREE.DoubleSide; m.transparent = true; m.depthWrite = false;
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor; m.blendDst = additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
  // Leave the water flag in destination alpha alone.
  m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
  m.vertexNode = clip; m.fragmentNode = frag;
  return m;
}

export interface GlassShape { pos: number[]; nor: number[]; uv: number[]; idx: number[] }

/** Hand-drawn glass: slightly wavy, dusty towards the corners, mirroring the evening. */
export function glassMesh(g: GlassShape, env: EnvMap, probes: Probes, shadows: Shadows): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(g.pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(g.nor), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.uv), 2));
  geo.setIndex(g.idx);
  const p = varying(attribute('position', 'vec3')), n0 = varying(attribute('normal', 'vec3')), q = varying(attribute('uv', 'vec2'));
  const frag = Fn(() => {
    const V = normalize(U.camPos.sub(p)).toVar(), w = noiseTex(p.xy.add(p.zz).mul(0.9)).xy.sub(0.5).mul(0.035).add(noiseTex(p.zy.mul(3.1)).yx.sub(0.5).mul(0.012));
    const n = normalize(n0.add(vec3(w.x, w.y, w.x.negate()))).toVar();
    n.assign(n.mul(dot(n, V).sign()));
    const nv = max(dot(n, V), 0.02).toVar(), R = reflect(V.negate(), n).toVar(), F = float(0.045).add(float(0.955).mul(pow(nv.oneMinus(), 5))).toVar();
    const open = saturate(luminance(probes.at(p.add(n.mul(0.1)), R, V)).div(max(luminance(env.diffuse(R)), 1e-5)));
    const sh = shadows.soft(p.add(n.mul(0.03)), U.lightDir, ign(screenCoordinate.xy.floor(), U.frame.mod(64))).toVar();
    const H = normalize(U.lightDir.add(V)), glint = ggx(saturate(dot(n, H)), nv, max(dot(n, U.lightDir), 0.02), float(0.006)).mul(saturate(dot(n, U.lightDir))).mul(F).min(300);
    const e = min(min(q.x, q.x.oneMinus()), min(q.y, q.y.oneMinus()));
    const dust = noiseTex(p.xy.add(p.zz).mul(1.7)).x.mul(0.11).add(smoothstep(0.16, 0.0, e).mul(0.16)).add(0.025).toVar();
    const lit = U.lightColor.mul(sh).mul(abs(dot(n, U.lightDir)).mul(0.6).add(0.15)).mul(1 / Math.PI).add(probes.at(p, n, V)).mul(vec3(0.5, 0.47, 0.42));
    return vec4(env.mirror(R, float(1.2)).mul(F).mul(open).add(U.lightColor.mul(sh).mul(glint)).add(lit.mul(dust)), F.mul(0.5).add(dust));
  })();
  const m = new THREE.Mesh(geo, forward('glass', frag, U.viewProj.mul(vec4(attribute('position', 'vec3'), 1)), false));
  m.frustumCulled = false; m.renderOrder = 5;
  return m;
}

export function quadGlass(g: GlassShape, c: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, n: THREE.Vector3) {
  const b = g.pos.length / 3;
  for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const p = c.clone().addScaledVector(x, u * 2 - 1).addScaledVector(y, v * 2 - 1); g.pos.push(p.x, p.y, p.z); g.nor.push(n.x, n.y, n.z); g.uv.push(u, v); }
  g.idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
}
export function tubeGlass(g: GlassShape, base: THREE.Vector3, prof: [number, number][], s = 1) {
  const b = g.pos.length / 3, n = 20;
  prof.forEach(([r, y], i) => { const a = prof[Math.max(i - 1, 0)], c = prof[Math.min(i + 1, prof.length - 1)], ny = -(c[0] - a[0]), nr = c[1] - a[1], l = Math.hypot(ny, nr); for (let j = 0; j <= n; j++) { const t = (j / n) * 6.2832; g.pos.push(base.x + Math.cos(t) * r * s, base.y + y * s, base.z + Math.sin(t) * r * s); g.nor.push((Math.cos(t) * nr) / l, ny / l, (Math.sin(t) * nr) / l); g.uv.push(0.5, 0.5); } });
  for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < n; j++) { const a = b + i * (n + 1) + j; g.idx.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
}

/** Flames as upright cards: blue root, white heart, orange tip. */
export function flames(list: { at: THREE.Vector3; w: number; h: number; lamp: Lamp; wild: number }[]): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  g.setAttribute('fa', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((f) => [f.at.x, f.at.y, f.at.z, f.w])), 4));
  g.setAttribute('fb', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((f) => [f.h, f.wild, Math.random() * 50, list.findIndex((q) => q.lamp === f.lamp)])), 4));
  g.instanceCount = list.length;
  const lampOf = (i: N): N => list.reduce((s: N, f, k) => s.add(step(abs(i.sub(k)), 0.4).mul(luminance(f.lamp.color))), float(0));
  const p = attribute('position', 'vec3'), a = attribute('fa', 'vec4'), b = attribute('fb', 'vec4');
  const side = normalize(cross(vec3(0, 1, 0), U.camPos.sub(a.xyz))), t = U.time.mul(b.y.mul(5).add(1.5)).add(b.z);
  const lean = sin(t.mul(3.1)).mul(0.5).add(sin(t.mul(7.7)).mul(0.3)).mul(b.y).mul(p.y.mul(p.y)).mul(a.w);
  const w = a.xyz.add(side.mul(p.x.mul(a.w).mul(1.6).add(lean))).add(vec3(0, p.y.mul(b.x).mul(sin(t.mul(5.3)).mul(b.y).mul(0.18).add(1)), 0));
  const q = varying(p.xy), power = varying(lampOf(b.w));
  const frag = Fn(() => {
    const y = q.y, r = pow(max(y, 0.001), 0.42).mul(pow(max(y.oneMinus(), 0), 0.72)).mul(1.0), d = abs(q.x).mul(1.6).div(max(r, 1e-3)).toVar();
    const body = smoothstep(1.0, 0.35, d).mul(smoothstep(0, 0.08, y)).toVar(), core = smoothstep(0.75, 0.0, d).mul(smoothstep(0.02, 0.3, y)).mul(smoothstep(1, 0.45, y));
    const c = mix(vec3(1.0, 0.34, 0.055), vec3(1.0, 0.72, 0.34), core).mul(body).add(vec3(0.05, 0.14, 0.5).mul(smoothstep(0.25, 0.0, y).mul(body).mul(0.5)));
    return vec4(c.mul(power).mul(70), 0);
  })();
  const m = new THREE.Mesh(g, forward('flame', frag, U.viewProj.mul(vec4(w, 1)), true));
  m.frustumCulled = false; m.renderOrder = 6;
  return m;
}

/** Hanging nets: real sheets of geometry, knotted twine drawn in the surface and thinned honestly with distance. */
export function netMesh(shapes: NetShape[], place: (p: [number, number, number]) => THREE.Vector3, scene: THREE.Scene, shadows: Shadows) {
  const pos: number[] = [], u2: number[] = [], idx: number[] = [];
  for (const s of shapes) {
    const b = pos.length / 3;
    for (let j = 0; j <= s.nv; j++) for (let i = 0; i <= s.nu; i++) { const p = place(s.at(i / s.nu, j / s.nv)); pos.push(p.x, p.y, p.z); u2.push((i / s.nu) * s.size[0], (j / s.nv) * s.size[1]); }
    for (let j = 0; j < s.nv; j++) for (let i = 0; i < s.nu; i++) { const a = b + j * (s.nu + 1) + i; idx.push(a, a + 1, a + s.nu + 1, a + 1, a + s.nu + 2, a + s.nu + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(u2), 2)); g.setIndex(idx); g.computeVertexNormals();
  const wp = varying(attribute('position', 'vec3')), n = varying(attribute('normal', 'vec3')), t = varying(attribute('uv', 'vec2'));
  const alpha = Fn(() => {
    const M = 0.042, r = vec2(t.x.add(t.y), t.x.sub(t.y)).mul(0.7071).div(M).toVar(), f = abs(fract(r).sub(0.5)).mul(-1).add(0.5).mul(M).toVar();
    const px = length(wp.sub(U.camPos)).mul(U.tanHalfFov).mul(U.invRes.y), th = float(0.0011), w = max(th, px.mul(0.75)).toVar();
    const knot = step(length(f), th.mul(2.3).max(w)), line = step(min(f.x, f.y), w);
    return max(line, knot).mul(step(hash21(floor(wp.xy.add(wp.zz).mul(1900)).add(U.frame.mod(17).mul(31))), th.div(w).add(0.02)));
  })();
  const m = new THREE.Mesh(g, surfaceMaterial({ name: 'net', side: THREE.DoubleSide, position: attribute('position', 'vec3'), alpha, surface: () => ({ albedo: mix(vec3(0.1, 0.13, 0.1), vec3(0.24, 0.21, 0.15), noiseTex(t.mul(0.7)).x), normal: normalize(n.mul(dot(n, U.camPos.sub(wp)).sign())), rough: float(0.9), ao: float(0.9) }) }));
  const s = new THREE.Mesh(g, shadowMaterial('net', shadows.clip.mul(vec4(attribute('position', 'vec3'), 1)), THREE.DoubleSide, alpha));
  s.userData.cascades = [0];
  for (const o of [m, s]) o.frustumCulled = false;
  scene.add(m); shadows.scene.add(s);
}

/** Wood smoke from the flue, marched through a drifting plume. */
export class Smoke {
  /** 0 out, 0.35 banked fire, 1 cooking. */
  readonly strength = uniform(0.35) as N;
  private readonly pass: Pass;

  constructor(from: THREE.Vector3, linZ2: RT, atm: Atmosphere, env: EnvMap, shadows: Shadows, noise: THREE.Texture, steps: number) {
    const O = vec3(from.x, from.y, from.z), HI = 7.5;
    const den = (p: N): N => {
      const y = p.y.sub(O.y).toVar(), age = pow(max(y, 0).div(0.92), 1.25).toVar();
      // Rises fast, then the breeze takes it; gusts lay it over.
      const drift = U.windDir.mul(age.mul(0.62).sub(float(1).sub(exp(age.mul(-1.1))).mul(0.4)).mul(U.wind.mul(1.5).add(0.25)));
      const wob = vec2(sin(age.mul(2.1).sub(U.time.mul(1.7))), sin(age.mul(1.6).sub(U.time.mul(1.3)).add(2))).mul(age.mul(0.045));
      const R = age.mul(0.24).add(0.12).toVar(), d = length(p.xz.sub(O.xz).sub(drift).sub(wob)).div(R).toVar();
      const q = p.sub(vec3(0, U.time.mul(0.75), 0)).sub(vec3(U.windDir.x, 0, U.windDir.y).mul(U.time.mul(0.25)));
      const n = texture3D(noise as N, q.div(1.15)).level(0).x.mul(0.62).add(texture3D(noise as N, q.div(0.41)).level(0).x.mul(0.38)).toVar();
      const edge = smoothstep(1.25, 0.25, d.add(n.oneMinus().mul(1.25)).sub(0.42));
      return edge.mul(smoothstep(0, 0.12, y)).mul(exp(age.mul(-0.3))).mul(this.strength).mul(9).div(R.mul(R).mul(6).add(0.35));
    };
    this.pass = new Pass('smoke', Fn(() => {
      const q = uv().toVar(), z = textureLoad(linZ2.texture, ivec2(q.mul(U.res))).x, ray = viewRay(q).toVar(), rl = length(ray).toVar(), d = ray.div(rl).toVar();
      const lo = O.add(vec3(-1.2, 0, -3.6)), hi = O.add(vec3(9, HI, 1.6)), inv = vec3(1).div(d.add(vec3(1e-5)));
      const a = lo.sub(U.camPos).mul(inv), b = hi.sub(U.camPos).mul(inv), mn = min(a, b), mx = max(a, b);
      const t0 = max(max(mn.x, max(mn.y, mn.z)), 0).toVar(), t1 = min(mx.x, min(mx.y, mx.z)).toVar();
      t1.assign(min(t1, isSky(z).select(float(1e5), z.mul(rl))));
      const o = vec4(0, 0, 0, 1).toVar();
      If(t1.greaterThan(t0).and(this.strength.greaterThan(0.01)), () => {
        const dt = t1.sub(t0).div(steps).toVar(), rnd = ign(q.mul(U.res), U.frame.mod(64)), T = float(1).toVar(), S = vec3(0).toVar();
        const cs = dot(d, U.lightDir), g = 0.55, ph = float((1 - g * g) / (4 * Math.PI)).div(pow(float(1 + g * g).sub(cs.mul(2 * g)), 1.5)).mul(0.75).add(0.03).toVar();
        const sky = env.diffuse(vec3(0, 1, 0)).mul(0.5).add(atm.skySoft(vec3(d.x, 0.2, d.z)).mul(0.25)).toVar();
        Loop({ start: int(0), end: int(steps), type: 'int', condition: '<', name: 'sm' }, ({ sm }: N) => {
          const p = U.camPos.add(d.mul(t0.add(float(sm).add(rnd).mul(dt)))).toVar(), k = den(p).toVar();
          If(k.greaterThan(0.01), () => {
            const tau = den(p.add(U.lightDir.mul(0.12))).mul(0.12).add(den(p.add(U.lightDir.mul(0.4))).mul(0.3));
            const l = U.lightColor.mul(shadows.hard(p, rnd)).mul(exp(tau.mul(-1.5)).mul(0.8).add(exp(tau.mul(-0.3)).mul(0.2))).mul(ph).mul(2.2).add(sky.mul(exp(k.mul(-0.12)))).mul(vec3(0.8, 0.82, 0.86));
            const e = exp(k.mul(dt).negate()).toVar();
            S.addAssign(l.mul(T).mul(e.oneMinus())); T.mulAssign(e);
          });
        });
        o.assign(vec4(S, T));
      });
      return o;
    })(), (m) => { m.transparent = true; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.SrcAlphaFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; });
  }

  render(r: Renderer, target: RT) { this.pass.render(r, target); }
}
void clamp; void sqrt;
