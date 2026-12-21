// Wind sea by inverse FFT (Tessendorf) in three wavelength bands, done with full-screen passes so it
// runs on both backends. All bands share one atlas; a radix-4 Stockham FFT needs 4 passes per axis.
import * as THREE from 'three/webgpu';
import { cos, float, floor, Fn, int, ivec2, mod, select, sin, texture, textureLoad, uniform, uv, vec2, vec4, type N } from '../gfx/tsl';
import { makeRT, Pass, PingPong, type Renderer, type RT } from '../gfx/pass';
import { Rng } from '../world/math';
import { U } from '../gfx/frame';

const SIZE = 256;
/** Patch edge per band, metres; chosen so they never line up. */
export const PATCH = [83, 17.3, 4.1] as const;
/** Wavelength limits of the bands. */
const BAND = [[83, 7.2], [7.2, 1.45], [1.45, 0.035]] as const;
const G = 9.81, KM = 370;

export class WindSea {
  /** Displacement (Dx, height, Dz) and slopes (dh/dx, dh/dz, fold) per band, as array layers. */
  readonly out: RT;
  private readonly h0: THREE.DataTexture;
  private readonly spec: PingPong;
  private readonly src0: N;
  private readonly src1: N;
  private readonly pInit: Pass;
  private readonly pX: Pass;
  private readonly pY: Pass;
  private readonly pOut: Pass;
  private readonly ns = uniform(1) as N;
  private readonly band = uniform(0) as N;
  readonly choppy = uniform(0.85) as N;

  constructor(windSpeed: number, dir: THREE.Vector2, amps: [number, number, number]) {
    this.h0 = this.spectrum(windSpeed, Math.atan2(dir.y, dir.x), amps);
    this.spec = PingPong.make(SIZE * 3, SIZE, { type: THREE.FloatType, count: 2, filter: 'nearest', name: 'fft' });
    this.out = makeRT(SIZE, SIZE, { count: 2, layers: 3, mips: true, wrap: 'repeat', anisotropy: 8, name: 'sea' });
    this.src0 = texture(this.spec.read.textures[0]);
    this.src1 = texture(this.spec.read.textures[1]);

    // Spectrum at the current time, packed as four complex signals carrying eight real fields.
    const init = (which: 0 | 1) => Fn(() => {
      const px = ivec2(uv().mul(vec2(SIZE * 3, SIZE))).toVar();
      const bandI = float(px.x.div(int(SIZE))).toVar();
      const n = vec2(float(px.x.mod(int(SIZE))), float(px.y)).toVar();
      const idx = select(n.lessThan(vec2(SIZE / 2)), n, n.sub(SIZE));
      const L = select(bandI.lessThan(0.5), float(PATCH[0]), select(bandI.lessThan(1.5), float(PATCH[1]), float(PATCH[2])));
      const k = idx.mul(float(2 * Math.PI).div(L)).toVar();
      const kl = k.length().max(1e-4).toVar();
      const w = kl.mul(G).mul(float(1).add(kl.div(KM).mul(kl.div(KM)))).sqrt();
      const ph = w.mul(U.time);
      const c = cos(ph).toVar(), s = sin(ph).toVar();
      const h = textureLoad(this.h0, px).toVar();
      // h0(k) e^{-iwt} + conj(h0(-k)) e^{iwt}: waves run along +k.
      const H = vec2(
        h.x.mul(c).add(h.y.mul(s)).add(h.z.mul(c)).sub(h.w.mul(s)),
        h.y.mul(c).sub(h.x.mul(s)).add(h.w.mul(c)).add(h.z.mul(s)),
      ).toVar();
      const iH = vec2(H.y.negate(), H.x).toVar();
      const plusI = (a: N, b: N): N => vec2(a.x.sub(b.y), a.y.add(b.x));
      const kx = k.x, kz = k.y;
      const Dx = iH.mul(kx.div(kl).negate()), Dz = iH.mul(kz.div(kl).negate());
      return which === 0
        ? vec4(plusI(H, Dx), plusI(Dz, iH.mul(kx)))
        : vec4(plusI(iH.mul(kz), H.mul(kx.mul(kx).div(kl))), plusI(H.mul(kz.mul(kz).div(kl)), H.mul(kx.mul(kz).div(kl))));
    })();
    this.pInit = new Pass('fft.init', [init(0), init(1)]);

    const stage = (axis: 0 | 1) => {
      const f = (src: () => N) => Fn(() => {
        const px = ivec2(uv().mul(vec2(SIZE * 3, SIZE))).toVar();
        const tile = px.x.div(int(SIZE)).mul(int(SIZE)).toVar();
        const i = float(axis === 0 ? px.x.sub(tile) : px.y).toVar();
        const span = this.ns.mul(4).toVar();
        const m = mod(i, span).toVar();
        const j = floor(i.div(span)).mul(this.ns).add(mod(m, this.ns)).toVar();
        const at = (q: number) => {
          const o = int(j.add(q * (SIZE / 4)));
          return textureLoad(src(), axis === 0 ? ivec2(tile.add(o), px.y) : ivec2(px.x, o));
        };
        const sum = at(0).toVar();
        for (let q = 1; q < 4; q++) {
          const a = m.mul(q * 2 * Math.PI).div(span);
          const c = cos(a).toVar(), s = sin(a).toVar(), v = at(q).toVar();
          sum.addAssign(vec4(v.x.mul(c).sub(v.y.mul(s)), v.x.mul(s).add(v.y.mul(c)), v.z.mul(c).sub(v.w.mul(s)), v.z.mul(s).add(v.w.mul(c))));
        }
        return sum;
      })();
      return new Pass(`fft.${axis ? 'y' : 'x'}`, [f(() => this.src0), f(() => this.src1)]);
    };
    this.pX = stage(0);
    this.pY = stage(1);

    // Unpack one band into its tiling, mip-mapped layer.
    const unpack = (which: 0 | 1) => Fn(() => {
      const px = ivec2(uv().mul(SIZE)).add(ivec2(int(this.band).mul(int(SIZE)), 0));
      const a = textureLoad(this.src0, px).toVar(), b = textureLoad(this.src1, px).toVar();
      if (which === 0) return vec4(a.y.mul(this.choppy), a.x, a.z.mul(this.choppy), 1);
      const jx = b.y.mul(this.choppy).add(1), jz = b.z.mul(this.choppy).add(1), jxz = b.w.mul(this.choppy);
      const fold = jx.mul(jz).sub(jxz.mul(jxz));
      const sx = a.w.div(jx.max(0.35)), sz = b.x.div(jz.max(0.35));
      return vec4(sx, sz, fold, sx.mul(sx).add(sz.mul(sz)));
    })();
    this.pOut = new Pass('fft.out', [unpack(0), unpack(1)]);
  }

  /** Directional wind-wave spectrum with capillary tail, split into the bands. */
  private spectrum(U10: number, dir: number, amps: [number, number, number]): THREE.DataTexture {
    const W = SIZE * 3, d = new Float32Array(W * SIZE * 4), r = new Rng(71);
    const kp = (G / (U10 * U10)) * 0.72;
    const one = (b: number, nx: number, nz: number): number => {
      const dk = (2 * Math.PI) / PATCH[b], kx = nx * dk, kz = nz * dk, k = Math.hypot(kx, kz);
      if (k < 1e-6 || (2 * Math.PI) / k > BAND[b][0] || (2 * Math.PI) / k <= BAND[b][1]) return 0;
      // Phillips-type saturation range with a JONSWAP-like peak, and a gentler slope for the ripples.
      const peak = Math.exp(-1.25 * (kp / k) ** 2);
      const tail = 1 / (1 + (k / 60) ** 1.1);
      const th = Math.atan2(kz, kx) - dir, s = 2 + 6 * Math.min(1, kp / k);
      const spread = Math.pow(Math.max(0, Math.cos(th / 2)), 2 * s) * 0.9 + 0.1 * Math.max(0, Math.cos(th)) + 0.02;
      const P = ((0.0081 / 2) * peak * tail * spread) / k ** 4 / Math.PI;
      return Math.sqrt(P * dk * dk * 0.5) * amps[b];
    };
    const re = new Float32Array(W * SIZE), im = new Float32Array(W * SIZE);
    for (let b = 0; b < 3; b++) for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
      const nx = x < SIZE / 2 ? x : x - SIZE, nz = z < SIZE / 2 ? z : z - SIZE, a = one(b, nx, nz), o = z * W + b * SIZE + x;
      re[o] = r.gauss() * a; im[o] = r.gauss() * a;
    }
    for (let b = 0; b < 3; b++) for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
      const o = z * W + b * SIZE + x, m = ((SIZE - z) % SIZE) * W + b * SIZE + ((SIZE - x) % SIZE);
      d.set([re[o], im[o], re[m], -im[m]], o * 4);
    }
    const t = new THREE.DataTexture(d, W, SIZE, THREE.RGBAFormat, THREE.FloatType);
    t.name = 'fft.h0';
    t.needsUpdate = true;
    return t;
  }

  private pass(p: Pass, r: Renderer) {
    this.src0.value = this.spec.read.textures[0];
    this.src1.value = this.spec.read.textures[1];
    p.render(r, this.spec.write);
    this.spec.swap();
  }

  update(r: Renderer) {
    this.pass(this.pInit, r);
    for (const p of [this.pX, this.pY]) for (let n = 1; n < SIZE; n *= 4) { this.ns.value = n; this.pass(p, r); }
    this.src0.value = this.spec.read.textures[0];
    this.src1.value = this.spec.read.textures[1];
    for (let b = 0; b < 3; b++) { this.band.value = b; this.pOut.render(r, this.out, b); }
  }

  /** (Dx, height, Dz) of a band. */
  disp(b: number, xz: N, lod: N): N {
    return texture(this.out.textures[0], xz.div(PATCH[b])).depth(int(b)).level(lod).xyz;
  }

  /** (slope x, slope z, fold, mean square slope) of a band; mips give unresolved roughness through the last channel. */
  slope(b: number, xz: N): N {
    return texture(this.out.textures[1], xz.div(PATCH[b])).depth(int(b));
  }

  slopeLod(b: number, xz: N, lod: N): N {
    return texture(this.out.textures[1], xz.div(PATCH[b])).depth(int(b)).level(lod);
  }
}
