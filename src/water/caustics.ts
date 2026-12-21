// Caustics by actually refracting sunlight: a fine grid lies on the rippled surface, each vertex follows its
// refracted ray to the bottom, and brightness is how much the grid was squeezed on the way.
import * as THREE from 'three/webgpu';
import {
  abs, attribute, dFdx, dFdy, float, If, instanceIndex, int, max, mix, normalize, pow, refract, select, smoothstep, texture, uniform, varying,
  vec3, vec4, Fn, type N,
} from '../gfx/tsl';
import { makeRT, type Renderer, type RT } from '../gfx/pass';
import { U } from '../gfx/frame';
import { PATCH, type WindSea } from './fft';

const L = PATCH[2];
const RES = 512;
/** Bottom depths the pattern is focused for. */
const DEPTHS = [0.4, 1.3];

/** Light lost to and through clear coastal water, per metre. */
export const EXTINCT = [0.38, 0.088, 0.068] as const;
/** Share of light that clear, slightly milky coastal water sends back up. */
export const BODY = [0.006, 0.025, 0.031] as const;

export class Caustics {
  private readonly rt: RT;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly depth = uniform(DEPTHS[0]) as N;

  constructor(sea: WindSea, grid: number) {
    this.rt = makeRT(RES, RES, { layers: DEPTHS.length, mips: true, wrap: 'repeat', anisotropy: 4, name: 'caustics' });
    const g = new THREE.InstancedBufferGeometry();
    const v = new Float32Array((grid + 1) ** 2 * 3), idx = new Uint32Array(grid * grid * 6);
    // The grid overhangs the tile so rays from outside can land in it.
    for (let j = 0, k = 0; j <= grid; j++) for (let i = 0; i <= grid; i++) { v[k++] = -0.22 + (1.44 * i) / grid; v[k++] = -0.22 + (1.44 * j) / grid; v[k++] = 0; }
    for (let j = 0, k = 0; j < grid; j++) for (let i = 0; i < grid; i++) { const a = j * (grid + 1) + i; idx.set([a, a + grid + 1, a + 1, a + 1, a + grid + 1, a + grid + 2], k); k += 6; }
    g.setAttribute('position', new THREE.BufferAttribute(v, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.instanceCount = 3; // one per colour: blue bends a little more than red
    const m = new THREE.NodeMaterial();
    m.side = THREE.DoubleSide;
    m.depthTest = false;
    m.depthWrite = false;
    m.transparent = true;
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.OneFactor;
    m.blendDst = THREE.OneFactor;
    const p = attribute('position', 'vec3').xy, xz = p.mul(L);
    const s = sea.slopeLod(2, xz, float(0.6)).xy.add(sea.slopeLod(1, xz, float(1)).xy.mul(0));
    const c = float(instanceIndex);
    const eta = float(1).div(float(1.3325).add(c.mul(0.0025)));
    const sun = U.lightDir.negate();
    const r = refract(sun, normalize(vec3(s.x.negate(), 1, s.y.negate())), eta), r0 = refract(sun, vec3(0, 1, 0), float(1 / 1.335));
    const off = r.xz.div(max(abs(r.y), 0.2)).sub(r0.xz.div(max(abs(r0.y), 0.2)));
    const q = p.add(off.mul(this.depth).div(L));
    m.vertexNode = vec4(q.x.mul(2).sub(1), float(1).sub(q.y.mul(2)), 0, 1);
    const old = varying(p);
    m.fragmentNode = Fn(() => {
      const a = dFdx(old).toVar(), b = dFdy(old).toVar();
      const e = abs(a.x.mul(b.y).sub(a.y.mul(b.x))).mul(RES * RES).min(24);
      const ch = varying(c);
      return vec4(select(ch.lessThan(0.5), e, 0), select(ch.greaterThan(0.5).and(ch.lessThan(1.5)), e, 0), select(ch.greaterThan(1.5), e, 0), 1);
    })();
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  update(r: Renderer) {
    r.setClearColor(0x000000, 0);
    r.autoClear = true;
    DEPTHS.forEach((d, i) => {
      this.depth.value = d;
      r.setRenderTarget(this.rt, i);
      r.render(this.scene, this.cam);
    });
    r.autoClear = false;
  }

  /** Focusing of sunlight at a submerged point, mean 1. */
  at(p: N, depth: N): N {
    return Fn(() => {
      const r0 = refract(U.lightDir.negate(), vec3(0, 1, 0), float(1 / 1.335));
      const s = p.xz.sub(r0.xz.div(max(abs(r0.y), 0.2)).mul(depth)).toVar();
      const lod = smoothstep(1.2, 4, depth).mul(4);
      const get = (i: number) => {
        const a = texture(this.rt.texture, s.div(L)).depth(int(i)).level(lod).xyz, b = texture(this.rt.texture, s.mul(0.717).yx.div(L).add(0.37)).depth(int(i)).level(lod).xyz;
        return a.mul(0.62).add(b.mul(0.38));
      };
      const c = vec3(1).toVar();
      If(depth.greaterThan(0.01), () => { c.assign(mix(get(0), get(1), smoothstep(0.35, 1.3, depth))); });
      // Sharpen what the sun's half-degree disc and the grid have softened.
      return mix(vec3(1), pow(c, vec3(1.25)).mul(0.93), smoothstep(0.0, 0.16, depth));
    })();
  }
}
