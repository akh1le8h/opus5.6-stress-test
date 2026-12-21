// Footprints. A height map of the beach that feet press into and the sea smooths out again.
import * as THREE from 'three/webgpu';
import { abs, attribute, clamp, exp, float, Fn, int, ivec2, length, max, min, mix, smoothstep, texture, textureLoad, uniform, uv, varying, vec2, vec4, type N } from '../gfx/tsl';
import { Pass, PingPong, type Renderer } from '../gfx/pass';
import { U } from '../gfx/frame';
import type { Surf } from '../water/surf';
import { PATHS } from './layout';
import { Rng, smoothOpen } from './math';

/** Covered square: corner and edge, metres. */
const X0 = -20, Z0 = -26, SIZE = 52, RES = 2048, MAX = 64;

export class Prints {
  private readonly rt = PingPong.make(RES, RES, { type: THREE.HalfFloatType, name: 'prints' });
  private readonly tex: N = texture(this.rt.read.texture);
  private readonly src: N = texture(this.rt.read.texture);
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly data: THREE.InstancedBufferAttribute;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly fade: Pass;
  private readonly dt = uniform(0) as N;
  private queue: number[] = [];

  constructor(surf: Surf) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    this.geo.setIndex([0, 1, 2, 1, 3, 2]);
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.geo.setAttribute('foot', this.data);
    const p = attribute('position', 'vec3').xy, f = attribute('foot', 'vec4'); // x, z, heading, signed size
    const c = f.z.cos(), s = f.z.sin(), side = f.w.sign(), size = f.w.abs();
    const l = p.mul(vec2(0.13, 0.22)).mul(size);
    const w = vec2(f.x.add(l.x.mul(c)).add(l.y.mul(s)), f.y.sub(l.x.mul(s)).add(l.y.mul(c)));
    const q = w.sub(vec2(X0, Z0)).div(SIZE);
    const m = new THREE.NodeMaterial();
    m.side = THREE.DoubleSide; m.depthTest = false; m.depthWrite = false; m.transparent = true;
    m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor;
    m.vertexNode = vec4(q.x.mul(2).sub(1), float(1).sub(q.y.mul(2)), 0, 1);
    const v = varying(vec2(p.x.mul(side), p.y));
    m.fragmentNode = Fn(() => {
      // Bare sole: heel, outer edge, ball and toes, with sand pushed up around it. y points to the toes.
      const e = (x: number, y: number, rx: number, ry: number): N => length(v.sub(vec2(x, y)).div(vec2(rx, ry)));
      const sole = min(min(e(0.02, -0.52, 0.3, 0.26), e(0.12, -0.12, 0.22, 0.4)), min(e(0.0, 0.3, 0.4, 0.27), min(e(-0.26, 0.66, 0.15, 0.13), e(0.12, 0.62, 0.28, 0.11)))).toVar();
      const deep = smoothstep(1.05, 0.62, sole).mul(mix(float(0.75), float(1), smoothstep(-0.2, 0.4, abs(v.y))));
      const rim = exp(sole.sub(1.22).mul(sole.sub(1.22)).mul(-22)).mul(0.33);
      return vec4(rim.sub(deep).mul(0.021), 0, 0, 1);
    })();
    const mesh = new THREE.Mesh(this.geo, m);
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    // Wind fills prints slowly; a wave wipes them at once.
    this.fade = new Pass('prints.fade', Fn(() => {
      const h = textureLoad(this.src, ivec2(uv().mul(RES))).x;
      const xz = uv().mul(SIZE).add(vec2(X0, Z0));
      const wet = smoothstep(0.9, 1, surf.foam.sample(surf.mapUv(xz)).level(0).y).mul(surf.inside(xz));
      const k = exp(this.dt.mul(mix(float(0.0016), float(1.3), wet)).negate());
      return vec4(clamp(h.mul(k), -0.05, 0.03), 0, 0, 1);
    })());
  }

  /** Presses one foot into the sand. `size` 1 is an adult; `left` mirrors it. */
  step(x: number, z: number, heading: number, left: boolean, size = 1) {
    if (this.queue.length < MAX * 4 * 8) this.queue.push(x, z, heading, left ? -size : size);
  }

  /** Lays down the tracks of the last few days along the paths. */
  history() {
    const r = new Rng(31337);
    for (const [k, path] of PATHS.entries()) for (let pass = 0; pass < (k === 1 ? 5 : 3); pass++) {
      const pts = smoothOpen(path, 0.31), off = r.range(-0.55, 0.55), back = r.next() < 0.5, size = r.next() < 0.5 ? 1 : 0.87;
      let left = false;
      for (let i = 1; i < pts.length - 1; i += 2) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i + 1], h = Math.atan2(bx - ax, bz - az) + (back ? Math.PI : 0);
        const w = off + 0.4 * Math.sin(i * 0.23 + pass), s = (left ? -0.1 : 0.1) + w;
        this.step(pts[i][0] + Math.cos(h) * s + r.range(-0.03, 0.03), pts[i][1] - Math.sin(h) * s + r.range(-0.03, 0.03), h + r.range(-0.12, 0.12) + (left ? -0.12 : 0.12), left, size);
        left = !left;
      }
    }
  }

  update(r: Renderer, dt: number) {
    this.dt.value = dt;
    this.src.value = this.rt.read.texture;
    this.fade.render(r, this.rt.write);
    this.rt.swap();
    while (this.queue.length) {
      const batch = this.queue.splice(0, MAX * 4);
      (this.data.array as Float32Array).set(batch);
      this.data.needsUpdate = true;
      this.geo.instanceCount = batch.length / 4;
      r.setRenderTarget(this.rt.read);
      r.render(this.scene, this.cam);
      if (this.queue.length) break; // one batch per frame: the attribute can only hold one set at a time
    }
    this.tex.value = this.rt.read.texture;
  }

  get pending() { return this.queue.length > 0; }

  /** Slope of the printed relief, for the ground's normal. */
  slope(xz: N): N {
    const q = xz.sub(vec2(X0, Z0)).div(SIZE).toVar(), e = 1 / RES;
    const H = (x: number, y: number) => this.tex.sample(q.add(vec2(x * e, y * e))).level(0).x;
    const g = vec2(H(-1, 0).sub(H(1, 0)), H(0, -1).sub(H(0, 1))).mul(RES / (2 * SIZE));
    const inside = min(min(q.x, q.x.oneMinus()), min(q.y, q.y.oneMinus()));
    return g.mul(smoothstep(0, 0.01, inside));
  }

  depth(xz: N): N {
    return this.tex.sample(xz.sub(vec2(X0, Z0)).div(SIZE)).level(0).x;
  }
}
void int; void max; void U;
