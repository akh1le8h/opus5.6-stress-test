// Owns the render targets and runs the frame.
import * as THREE from 'three/webgpu';
import { float, Fn, ivec2, select, texture, textureLoad, uniform, uv, vec4, type N } from './tsl';
import { makeRT, Pass, type Renderer, type RT } from './pass';
import { makeGBuffer } from './gbuffer';
import { U } from './frame';
import { SKY_Z } from './screen';
import { Shadows } from './shadows';
import { lightingPass, skyPass, type LightingInputs } from './lighting';
import { Post } from './post';
import { Profiler } from './profiler';
import { contactShadow, ScreenGI } from './gi';
import { Haze } from './fog';
import type { Quality } from '../app/quality';
import type { Atmosphere } from '../sky/atmosphere';
import type { Clouds } from '../sky/clouds';
import type { EnvMap } from '../sky/envmap';

const HALTON = Array.from({ length: 32 }, (_, i) => {
  const h = (n: number, b: number) => { let f = 1, r = 0; while (n > 0) { f /= b; r += f * (n % b); n = Math.floor(n / b); } return r; };
  return [h(i + 1, 2) - 0.5, h(i + 1, 3) - 0.5] as const;
});

export class Pipeline {
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.08, 40000);
  readonly opaque = new THREE.Scene();
  readonly shadows: Shadows;
  readonly gbuffer: RT;
  readonly linZ: RT;
  readonly lit: RT;
  /** Lit scene with water, fog and particles added; shares the G-buffer's depth. */
  readonly hdr: RT;
  /** Linear depth including the water surface. */
  readonly linZ2: RT;
  /** Last frame's finished image, for reflections. */
  readonly previous: N = texture(new THREE.Texture());
  water: THREE.Scene | null = null;
  /** Glass, flames and other forward-drawn things, after the water. */
  readonly fx = new THREE.Scene();
  /** Drawn over the haze. */
  smoke: { render(r: Renderer, target: RT): void } | null = null;
  /** Work that needs this frame's shadow maps. */
  afterShadows: (() => void) | null = null;
  clouds: Clouds | null = null;
  gi!: ScreenGI;
  haze!: Haze;
  post!: Post;
  private pLinZ!: Pass;
  private pSky!: Pass;
  private pLight!: Pass;
  private pBlit!: Pass;
  private readonly reversed = uniform(1) as N;
  private readonly unjittered = new THREE.Matrix4();
  private readonly lastPos = new THREE.Vector3();
  private readonly lastQuat = new THREE.Quaternion();
  private width = 2;
  private height = 2;
  frame = 0;
  /** 0..1, set while the hour is being changed by hand: clouds and exposure forget the old light sooner. */
  rush = 0;
  private debug: Pass | null = null;
  readonly prof: Profiler;

  constructor(readonly renderer: Renderer, readonly quality: Quality, bench = false) {
    this.prof = new Profiler(renderer, bench);
    this.camera.coordinateSystem = renderer.coordinateSystem;
    (this.camera as unknown as { _reversedDepth: boolean })._reversedDepth = renderer.reversedDepthBuffer;
    this.opaque.matrixWorldAutoUpdate = false;
    this.fx.matrixWorldAutoUpdate = false;
    this.gbuffer = makeGBuffer(2, 2);
    this.linZ = makeRT(2, 2, { type: THREE.FloatType, format: THREE.RedFormat, filter: 'nearest', name: 'linZ' });
    this.lit = makeRT(2, 2, { name: 'lit' });
    this.hdr = makeRT(2, 2, { name: 'hdr', depthTexture: this.gbuffer.depthTexture });
    this.linZ2 = makeRT(2, 2, { type: THREE.FloatType, format: THREE.RedFormat, filter: 'nearest', name: 'linZ2' });
    this.shadows = new Shadows(renderer, quality.shadowSize, quality.shadowSplits, { search: quality.shadowSearch, filter: quality.shadowFilter });
  }

  /** Builds the passes once the world has supplied its shading inputs. */
  build(atm: Atmosphere, env: EnvMap, extra: Partial<LightingInputs>, air?: (p: N) => { density: N; ambient: N; indoor: N }) {
    const D = this.gbuffer.depthTexture!;
    this.pLinZ = new Pass('linZ', Fn(() => {
      const d = textureLoad(D, ivec2(uv().mul(U.res))).x.toVar();
      const ndc = select(U.depthParams.z.greaterThan(0.5), d, d.mul(2).sub(1));
      const z = U.depthParams.y.div(ndc.add(U.depthParams.x));
      const empty = select(this.reversed.greaterThan(0.5), d.lessThanEqual(0), d.greaterThanEqual(1));
      return vec4(select(empty, float(SKY_Z), z), 0, 0, 1);
    })());
    this.reversed.value = this.renderer.reversedDepthBuffer ? 1 : 0;
    // ?debug=normal|albedo|rough|ao shows a G-buffer channel instead of the picture.
    const dbg = new URLSearchParams(location.search).get('debug');
    if (dbg) {
      const g = this.gbuffer.textures, p = ivec2(uv().mul(U.res));
      const n = textureLoad(g[1], p), a = textureLoad(g[0], p);
      this.debug = new Pass('debug', vec4(({ normal: n.xyz.mul(0.5).add(0.5), albedo: a.xyz, rough: vec4(n.w).xyz, ao: vec4(a.w).xyz } as Record<string, N>)[dbg], 1));
    }
    const Q = this.quality;
    this.gi = new ScreenGI(this.linZ, this.gbuffer, this.previous, { slices: Q.giSlices, steps: Q.giSteps });
    this.haze = new Haze(this.shadows, atm, this.linZ2, Q.hazeSteps, air);
    const inputs: LightingInputs = {
      gbuffer: this.gbuffer, linZ: this.linZ, shadows: this.shadows, atm, env,
      gi: (_q, p) => this.gi.at(p), contact: contactShadow(this.linZ, Q.contactSteps), ...extra,
    };
    this.pSky = skyPass(inputs);
    this.pLight = lightingPass(inputs);
    this.pBlit = new Pass('blit', Fn(() => textureLoad(this.lit.texture, ivec2(uv().mul(U.res))))());
    this.post = new Post(this.width, this.height, this.hdr, this.linZ2, this.gbuffer, { bloomLevels: 7, lens: this.quality.name === 'full' });
  }

  setSize(w: number, h: number) {
    this.width = w; this.height = h;
    this.camera.aspect = w / h;
    this.gbuffer.setSize(w, h);
    this.linZ.setSize(w, h);
    this.lit.setSize(w, h);
    this.hdr.setSize(w, h);
    this.linZ2.setSize(w, h);
    this.gi?.setSize(w, h);
    this.haze?.setSize(w, h);
    this.clouds?.setSize(Math.ceil(w * this.quality.cloudScale), Math.ceil(h * this.quality.cloudScale));
    this.post?.setSize(w, h);
    U.res.value.set(w, h);
    U.invRes.value.set(1 / w, 1 / h);
  }

  /** Updates camera uniforms. Call once per frame after moving the camera. */
  begin(dt: number, time: number) {
    const c = this.camera, u = U;
    c.updateMatrixWorld();
    c.updateProjectionMatrix();
    // A jump cut invalidates temporal history.
    if (c.position.distanceTo(this.lastPos) > 6 || Math.abs(c.quaternion.dot(this.lastQuat)) < 0.9) this.post?.reset();
    this.lastPos.copy(c.position); this.lastQuat.copy(c.quaternion);

    if (this.frame === 0) u.prevViewProj.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    else u.prevViewProj.value.copy(u.viewProjClean.value);
    u.prevCamPos.value.copy(u.camPos.value);
    u.camPos.value.copy(c.position);
    u.viewProjClean.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    this.unjittered.copy(c.projectionMatrix);

    const [jx, jy] = HALTON[this.frame % 32];
    u.prevJitter.value.copy(u.jitter.value);
    u.jitter.value.set(jx, jy);
    const e = c.projectionMatrix.elements;
    // Shifting the frustum by a sub-pixel amount; screen y runs down.
    e[8] += (2 * jx) / this.width;
    e[9] -= (2 * jy) / this.height;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    u.viewProj.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    u.view.value.copy(c.matrixWorldInverse);

    const m = c.matrixWorld.elements;
    const right = new THREE.Vector3(m[0], m[1], m[2]), up = new THREE.Vector3(m[4], m[5], m[6]), fwd = new THREE.Vector3(-m[8], -m[9], -m[10]);
    u.camFwd.value.copy(fwd);
    // x/-z = (ndc.x + P[8]) / P[0], likewise for y; ndc runs -1..1 across uv 0..1.
    u.rayX.value.copy(right).multiplyScalar(2 / e[0]);
    u.rayY.value.copy(up).multiplyScalar(-2 / e[5]);
    u.rayBase.value.copy(fwd).addScaledVector(right, (-1 + e[8]) / e[0]).addScaledVector(up, (1 + e[9]) / e[5]);
    u.depthParams.value.set(e[10], e[14], this.renderer.reversedDepthBuffer || this.renderer.coordinateSystem === THREE.WebGPUCoordinateSystem ? 1 : 0);
    u.tanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(c.fov) / 2);
    u.prevTime.value = u.time.value;
    u.time.value = time;
    u.dt.value = dt;
    u.frame.value = this.frame;
  }

  render(dt: number, target: RT | null = null) {
    const r = this.renderer;
    this.shadows.update(this.camera);
    const P = this.prof;
    P.section('shadows', () => this.shadows.render(r, () => true));
    if (this.afterShadows) P.section('probes', this.afterShadows);
    P.section('gbuffer', () => {
      r.autoClear = true;
      r.setRenderTarget(this.gbuffer);
      r.render(this.opaque, this.camera);
      r.autoClear = false;
      this.pLinZ.render(r, this.linZ);
    });
    if (this.clouds) P.section('clouds', () => this.clouds!.update(r, dt, this.post.age.value < 1 ? 1 : this.rush));
    this.previous.value = this.post.history.read.texture;
    P.section('gi', () => this.gi.render(r));
    P.section('lighting', () => {
      this.pSky.render(r, this.lit);
      this.pLight.render(r, this.lit);
    });
    P.section('water', () => {
      this.pBlit.render(r, this.hdr);
      if (this.water) {
        r.setRenderTarget(this.hdr);
        r.render(this.water, this.camera);
        r.render(this.fx, this.camera);
      }
      this.pLinZ.render(r, this.linZ2);
    });
    P.section('haze', () => {
      this.smoke?.render(r, this.hdr);
      this.haze.render(r, this.hdr);
    });
    P.section('post', () => {
      this.post.resolve(r);
      this.post.output(r, target, dt, this.rush);
    });
    this.debug?.render(r, target);
    this.camera.projectionMatrix.copy(this.unjittered);
    this.frame++;
  }
}
