// Image-based lighting baked from our own sky while the app runs.
import * as THREE from 'three/webgpu';
import {
  asin, atan, clamp, cos, cubeTexture, dot, float, Fn, int, Loop, max, mix, normalize, saturate, sin, smoothstep, sqrt, texture,
  uv, vec2, vec3, vec4, type N,
} from '../gfx/tsl';
import { makeRT, Pass, type Renderer } from '../gfx/pass';
import { U } from '../gfx/frame';
import type { Atmosphere } from './atmosphere';

const PI = Math.PI;
const PMREM_LODS = 5; // 256 px faces down to 8 px

const equiDir = (q: N): N => {
  const el = q.y.sub(0.5).mul(PI), az = q.x.sub(0.5).mul(2 * PI);
  return vec3(cos(el).mul(cos(az)), sin(el), cos(el).mul(sin(az)));
};
const equiUv = (d: N): N => vec2(atan(d.z, d.x).div(2 * PI).add(0.5), asin(clamp(d.y, -1, 1)).div(PI).add(0.5));

const octEncode = (n: N): N => {
  const s = n.x.abs().add(n.y.abs()).add(n.z.abs());
  const p = n.xz.div(s);
  const f = float(1).sub(p.yx.abs()).mul(p.sign().add(p.sign().abs().oneMinus()));
  return n.y.lessThan(0).select(f, p).mul(0.5).add(0.5);
};
const octDecode = (q: N): N => {
  const p = q.mul(2).sub(1);
  const y = float(1).sub(p.x.abs()).sub(p.y.abs());
  const f = float(1).sub(p.yx.abs()).mul(p.sign().add(p.sign().abs().oneMinus()));
  const xz = y.lessThan(0).select(f, p);
  return normalize(vec3(xz.x, y, xz.y));
};

export class EnvMap {
  /** Sky and clouds, equirectangular, mip-mapped. */
  readonly equi = makeRT(1024, 512, { mips: true, name: 'env.equi' });
  private readonly irr = makeRT(24, 24, { name: 'env.irradiance' });
  private readonly pmrem: THREE.PMREMGenerator;
  private pmremRT: THREE.RenderTarget | null = null;
  private readonly prefiltered: N;
  private readonly pEqui: Pass;
  private readonly pIrr: Pass;

  /** `clouds(dir)` returns (radiance, transmittance) of the cloud layer. */
  constructor(renderer: Renderer, atm: Atmosphere, clouds: ((dir: N) => N) | null) {
    this.equi.texture.wrapS = THREE.RepeatWrapping;
    this.pmrem = new THREE.PMREMGenerator(renderer as never);
    this.prefiltered = cubeTexture(new THREE.CubeTexture());
    this.pEqui = new Pass('env.equi', Fn(() => {
      const d = equiDir(uv()).toVar();
      const up = normalize(vec3(d.x, max(d.y.abs(), 0.004), d.z)).toVar();
      const col = atm.skySoft(up).toVar();
      if (clouds) {
        const c = clouds(up).toVar();
        col.assign(col.mul(c.w).add(c.xyz));
      }
      // Below the horizon: open water. It mirrors the sky at grazing angles and is deep blue underneath.
      const f = float(0.02).add(float(0.98).mul(d.y.abs().oneMinus().pow(5)));
      const sunE = U.lightColor.mul(max(U.lightDir.y, 0));
      const deep = vec3(0.012, 0.05, 0.066).mul(sunE.mul(1 / PI).add(atm.skySoft(vec3(0, 1, 0)).mul(0.9)));
      col.assign(mix(col, col.mul(f).add(deep), smoothstep(0.0, -0.02, d.y)));
      return vec4(col.min(60), 1);
    })());

    // Cosine-weighted irradiance / pi, octahedral.
    const env = texture(this.equi.texture);
    this.pIrr = new Pass('env.irradiance', Fn(() => {
      // Overscan by half a texel so bilinear reads at the map border stay correct.
      const n = octDecode(uv().sub(0.5).mul(24 / 23).add(0.5).clamp(0, 1)).toVar();
      const s = vec3(0).toVar();
      const NX = 32, NY = 16;
      const w = float(0).toVar();
      Loop(NX * NY, ({ i }: N) => {
        const x = float(int(i).mod(int(NX))).add(0.5).div(NX), y = float(int(i).div(int(NX))).add(0.5).div(NY);
        const d = equiDir(vec2(x, y));
        const k = max(dot(n, d), 0).mul(cos(y.sub(0.5).mul(PI))).toVar();
        s.addAssign(env.sample(vec2(x, y)).level(5).xyz.mul(k));
        w.addAssign(k);
      });
      return vec4(s.div(max(w, 1e-4)), 1);
    })());
  }

  update(r: Renderer) {
    this.pEqui.render(r, this.equi);
    this.pIrr.render(r, this.irr);
    this.pmremRT = this.pmrem.fromEquirectangular(this.equi.texture, this.pmremRT as never) as unknown as THREE.RenderTarget;
    this.prefiltered.value = this.pmremRT.texture;
  }

  /** Mean incoming radiance over the hemisphere around `n`: multiply by albedo for diffuse light. */
  diffuse(n: N): N {
    return texture(this.irr.texture, octEncode(n)).level(0).xyz;
  }

  /** GGX-prefiltered reflection. */
  specular(dir: N, rough: N): N {
    const a = float(1).sub(rough);
    return this.prefiltered.sample(dir).level(float(1).sub(a.mul(a)).mul(PMREM_LODS)).xyz;
  }

  /** Sharp reflection with an explicit blur, in mips of the 1024-wide map. */
  mirror(dir: N, lod: N): N {
    return texture(this.equi.texture, equiUv(dir)).level(lod).xyz;
  }
}
void saturate; void sqrt;
