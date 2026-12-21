// GPU side of the ground: height, normals, masks and large-scale sky occlusion.
import * as THREE from 'three/webgpu';
import {
  clamp, cos, float, floor, fn, Fn, fract, int, ivec2, Loop, max, mix, normalize, sin, smoothstep, sqrt, texture, textureLoad, uv,
  vec2, vec3, vec4, type N,
} from '../gfx/tsl';
import { makeRT, Pass, type Renderer } from '../gfx/pass';
import { FAR, FRES, HRES, WORLD } from './layout';
import { MRES, sampleGrid, type HeightfieldData } from './heightfield';

export class Ground {
  readonly height: THREE.DataTexture;
  readonly far: THREE.DataTexture;
  readonly maskA: THREE.DataTexture;
  readonly maskB: THREE.DataTexture;
  readonly normals = makeRT(HRES, HRES, { mips: true, anisotropy: 8, name: 'ground.normals' });
  readonly farNormals = makeRT(FRES, FRES, { mips: true, anisotropy: 8, name: 'ground.farNormals' });
  /** Sky visibility (x), mean direction of the open sky (yz). */
  readonly occlusion = makeRT(512, 512, { name: 'ground.occlusion' });

  constructor(readonly data: HeightfieldData) {
    const field = (d: Float32Array, n: number, name: string) => {
      const t = new THREE.DataTexture(d as Float32Array<ArrayBuffer>, n, n, THREE.RedFormat, THREE.FloatType);
      t.name = name;
      t.needsUpdate = true;
      return t;
    };
    this.height = field(data.h, HRES, 'ground.height');
    this.far = field(data.far, FRES, 'ground.far');
    const mask = (d: Uint8Array, name: string) => {
      const t = new THREE.DataTexture(d as Uint8Array<ArrayBuffer>, MRES, MRES, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.name = name;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.needsUpdate = true;
      return t;
    };
    this.maskA = mask(data.maskA, 'ground.maskA');
    this.maskB = mask(data.maskB, 'ground.maskB');
  }

  /** Terrain height on the CPU, identical to what the GPU draws. */
  at(x: number, z: number): number {
    const e = Math.max(Math.abs(x), Math.abs(z));
    return e < WORLD / 2 - 5 ? sampleGrid(this.data.h, HRES, x, z) : sampleGrid(this.data.far, FRES, x, z, FAR);
  }

  normalAt(x: number, z: number, out = new THREE.Vector3(), e = 0.1): THREE.Vector3 {
    return out.set(this.at(x - e, z) - this.at(x + e, z), 2 * e, this.at(x, z - e) - this.at(x, z + e)).normalize();
  }

  mask(which: 'A' | 'B', c: 0 | 1 | 2 | 3, x: number, z: number): number {
    const i = Math.max(0, Math.min(MRES - 1, Math.floor((x / WORLD + 0.5) * MRES)));
    const j = Math.max(0, Math.min(MRES - 1, Math.floor((z / WORLD + 0.5) * MRES)));
    return (which === 'A' ? this.data.maskA : this.data.maskB)[(j * MRES + i) * 4 + c] / 255;
  }

  mapUv(xz: N): N {
    return xz.div(WORLD).add(0.5);
  }

  /** 0 in the detailed area, 1 in the coarse surroundings. */
  farness(xz: N): N {
    const a = xz.abs();
    return smoothstep(WORLD / 2 - 9, WORLD / 2 - 3, max(a.x, a.y));
  }

  private _h: N = null;
  /** Bilinear terrain height. */
  heightAt(xz: N): N {
    this._h ??= fn('terrainHeight', 'float', [['xz', 'vec2']], ([p]) => {
      const read = (tex: THREE.Texture, res: number, size: number) => {
        const t = clamp(p.div(size).add(0.5).mul(res).sub(0.5), 0, res - 1.001).toVar();
        const i = floor(t).toVar(), f = fract(t).toVar();
        const H = (x: number, y: number) => textureLoad(tex, ivec2(i.add(vec2(x, y)))).x;
        return mix(mix(H(0, 0), H(1, 0), f.x), mix(H(0, 1), H(1, 1), f.x), f.y);
      };
      return mix(read(this.height, HRES, WORLD), read(this.far, FRES, FAR), this.farness(p));
    });
    return this._h(xz);
  }

  /** Terrain normal in the fragment stage, mip-mapped. */
  normal(xz: N): N {
    const near = texture(this.normals.texture, this.mapUv(xz)).xy, far = texture(this.farNormals.texture, xz.div(FAR).add(0.5)).xy;
    const t = mix(near, far, this.farness(xz)).toVar();
    return vec3(t.x, sqrt(max(float(1).sub(t.dot(t)), 0.02)), t.y);
  }

  bake(r: Renderer) {
    const normals = (tex: THREE.Texture, res: number, size: number) => new Pass('ground.normals', Fn(() => {
      const p = ivec2(uv().mul(res)).toVar();
      const H = (x: number, y: number) => textureLoad(tex, clamp(p.add(ivec2(x, y)), ivec2(0), ivec2(res - 1))).x;
      const n = normalize(vec3(H(-1, 0).sub(H(1, 0)), (2 * size) / res, H(0, -1).sub(H(0, 1))));
      return vec4(n.x, n.z, 0, 1);
    })());
    normals(this.height, HRES, WORLD).render(r, this.normals);
    normals(this.far, FRES, FAR).render(r, this.farNormals);

    // Horizon scan: how much sky each point of the ground can see, and where it is.
    new Pass('ground.occlusion', Fn(() => {
      const xz = uv().sub(0.5).mul(WORLD).toVar();
      const h0 = max(this.heightAt(xz), 0).add(0.04).toVar();
      const vis = float(0).toVar(), bent = vec2(0).toVar();
      const DIRS = 24, STEPS = 20;
      Loop({ start: int(0), end: int(DIRS), type: 'int', condition: '<', name: 'di' }, ({ di }: N) => {
        const a = float(di).add(0.5).mul((Math.PI * 2) / DIRS);
        const d = vec2(cos(a), sin(a)).toVar();
        const hor = float(0).toVar();
        Loop({ start: int(0), end: int(STEPS), type: 'int', condition: '<', name: 'st' }, ({ st }: N) => {
          const t = float(st).add(0.6).div(STEPS);
          const l = t.mul(t).mul(60).add(0.12).toVar();
          hor.assign(max(hor, this.heightAt(xz.add(d.mul(l))).sub(h0).div(l)));
        });
        const v = float(1).div(hor.mul(hor).add(1)).toVar();
        vis.addAssign(v.div(DIRS));
        bent.addAssign(d.mul(v).div(DIRS));
      });
      return vec4(vis, bent.mul(1.6), 0);
    })()).render(r, this.occlusion);
  }
}
