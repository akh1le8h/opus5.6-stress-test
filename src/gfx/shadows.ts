// Four stabilised sun/moon shadow cascades in one depth atlas, filtered with contact-hardening
// soft shadows: penumbrae grow with the distance between caster and receiver as they do in nature.
import * as THREE from 'three/webgpu';
import {
  abs, clamp, cos, dot, float, floor, Fn, If, int, ivec2, Loop, max, min, mix, select, sin, smoothstep, sqrt, step, textureLoad,
  uniform, vec2, vec3, vec4, type N,
} from './tsl';
import type { Renderer, RT } from './pass';
import { U } from './frame';

export const CASCADES = 4;
/** Lamps with shadow maps of their own. */
const LAMPS = 2;

interface Cascade {
  cam: THREE.OrthographicCamera;
  /** World -> (u, v, linear depth), all 0..1 inside the cascade. */
  mat: N;
  /** (texel size in metres, depth range in metres, width in metres). */
  info: N;
  radius: number;
}

/** Forward and up of the lamp's six views: +x, -x, +y, -y, +z, -z. */
const FACES: [[number, number, number], [number, number, number]][] = [[[1, 0, 0], [0, 1, 0]], [[-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, 1, 0]], [[0, 0, -1], [0, 1, 0]]];

const _c = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3();

export class Shadows {
  readonly rt: RT;
  readonly depth: THREE.DepthTexture;
  readonly scene = new THREE.Scene();
  readonly cascades: Cascade[] = [];
  /** Clip matrix of the cascade being rendered; caster materials use it. */
  readonly clip = uniform(new THREE.Matrix4()) as N;
  /** Index of the cascade being rendered, so casters can pick cheaper detail. */
  readonly index = uniform(0) as N;
  private readonly splits: number[];
  private readonly face: number;
  private readonly lampCam = new THREE.PerspectiveCamera(90.5, 1, 0.055, 24);
  private readonly lampPos = Array.from({ length: LAMPS }, () => uniform(new THREE.Vector3()) as N);
  private readonly lampProj = uniform(new THREE.Vector4()) as N;
  private readonly reversed: boolean;
  private readonly lit = new THREE.Vector3();

  constructor(renderer: Renderer, readonly size: number, splits: number[], private readonly taps: { search: number; filter: number }) {
    this.reversed = renderer.reversedDepthBuffer;
    this.splits = splits;
    // Two strips under the cascades hold the six views of each lamp.
    this.face = Math.floor((size * 2) / 6);
    this.depth = new THREE.DepthTexture(size * 2, size * 2 + this.face * LAMPS, THREE.FloatType);
    this.depth.name = 'shadow.atlas';
    this.rt = new THREE.RenderTarget(size * 2, size * 2 + this.face * LAMPS, { count: 0, depthTexture: this.depth } as THREE.RenderTargetOptions);
    this.scene.matrixWorldAutoUpdate = false;
    for (let i = 0; i < CASCADES; i++) {
      const cam = new THREE.OrthographicCamera();
      cam.coordinateSystem = renderer.coordinateSystem;
      (cam as unknown as { _reversedDepth: boolean })._reversedDepth = this.reversed;
      this.cascades.push({ cam, mat: uniform(new THREE.Matrix4()), info: uniform(new THREE.Vector3()), radius: 1 });
    }
  }

  /** Fits the cascades to the view. */
  update(cam: THREE.PerspectiveCamera) {
    const L = this.lit.copy(U.lightDir.value);
    const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2), diag = tan * Math.hypot(1, cam.aspect);
    _f.copy(L).negate();
    _r.set(0, 1, 0).cross(_f);
    if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0);
    _r.normalize();
    _u.crossVectors(_f, _r).normalize();
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    let near = 0;
    this.cascades.forEach((c, i) => {
      const far = this.splits[i];
      // Bounding sphere of the frustum slice: constant size, so the texel grid never changes scale.
      const k = 1 + diag * diag;
      const mid = Math.min(((far + near) * k) / 2, far);
      const rad = mid >= far ? far * diag : Math.hypot(far - mid, far * diag);
      c.radius = Math.ceil(rad * 8) / 8 + 0.25;
      near = far * 0.86;
      _c.copy(cam.position).addScaledVector(fwd, mid);
      const texel = (c.radius * 2) / this.size;
      const x = Math.floor(_c.dot(_r) / texel) * texel, y = Math.floor(_c.dot(_u) / texel) * texel, z = _c.dot(_f);
      const back = Math.max(170, c.radius * 1.6), range = back + c.radius * 1.4 + 40;
      const cc = c.cam;
      cc.left = -c.radius; cc.right = c.radius; cc.top = c.radius; cc.bottom = -c.radius;
      cc.near = 0; cc.far = range;
      const px = _r.x * x + _u.x * y + _f.x * (z - back), py = _r.y * x + _u.y * y + _f.y * (z - back), pz = _r.z * x + _u.z * y + _f.z * (z - back);
      // Camera looks along -z: basis (right, up, -forward).
      cc.matrixWorld.set(_r.x, _u.x, -_f.x, px, _r.y, _u.y, -_f.y, py, _r.z, _u.z, -_f.z, pz, 0, 0, 0, 1);
      cc.matrixAutoUpdate = false;
      cc.matrixWorldAutoUpdate = false;
      cc.matrixWorldInverse.copy(cc.matrixWorld).invert();
      cc.updateProjectionMatrix();
      const w = 2 * c.radius;
      c.mat.value.set(
        _r.x / w, _r.y / w, _r.z / w, 0.5 - x / w,
        -_u.x / w, -_u.y / w, -_u.z / w, 0.5 + y / w,
        _f.x / range, _f.y / range, _f.z / range, -(z - back) / range,
        0, 0, 0, 1,
      );
      c.info.value.set(texel, range, w);
    });
  }

  /** Draws the casters. `which` limits the work to some cascades (far ones may refresh less often). */
  render(r: Renderer, which: (i: number) => boolean) {
    let first = true;
    this.cascades.forEach((c, i) => {
      if (!which(i)) return;
      this.rt.viewport.set((i % 2) * this.size, Math.floor(i / 2) * this.size, this.size, this.size);
      this.clip.value.multiplyMatrices(c.cam.projectionMatrix, c.cam.matrixWorldInverse);
      this.index.value = i;
      // Casters can opt out of cascades where they would be too fine to matter.
      for (const o of this.scene.children) { const w = o.userData.cascades as number[] | undefined; if (w) o.visible = !o.userData.empty && w.includes(i); }
      r.autoClear = first;
      r.setRenderTarget(this.rt);
      r.render(this.scene, c.cam);
      first = false;
    });
    r.autoClear = false;
  }

  /** Renders what the lamp sees in all six directions. Casters opt in with `userData.lamp`. */
  renderLamp(r: Renderer, k: number, pos: THREE.Vector3) {
    const c = this.lampCam;
    c.coordinateSystem = r.coordinateSystem;
    (c as unknown as { _reversedDepth: boolean })._reversedDepth = this.reversed;
    c.updateProjectionMatrix();
    const e = c.projectionMatrix.elements;
    this.lampPos[k].value.copy(pos);
    this.lampProj.value.set(e[0], e[10], e[14], r.coordinateSystem === THREE.WebGPUCoordinateSystem || this.reversed ? 1 : 0);
    for (const o of this.scene.children) o.visible = !!o.userData.lamp && !o.userData.empty;
    FACES.forEach(([f, u], i) => {
      c.position.copy(pos);
      c.up.set(...u);
      c.lookAt(pos.x + f[0], pos.y + f[1], pos.z + f[2]);
      c.updateMatrixWorld();
      this.clip.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
      this.rt.viewport.set(i * this.face, this.size * 2 + k * this.face, this.face, this.face);
      r.setRenderTarget(this.rt);
      r.render(this.scene, c);
    });
    for (const o of this.scene.children) o.visible = true;
  }

  /** Lamplight reaching a point, with the soft edge of a small flame. */
  lamp(k: number, p: N, n: N, rnd: N): N {
    return Fn(() => {
      const d = p.add(n.mul(0.025)).sub(this.lampPos[k]).toVar(), a = abs(d).toVar(), m = max(a.x, max(a.y, a.z)).toVar();
      const id = select(a.x.greaterThanEqual(m), select(d.x.greaterThan(0), float(0), float(1)), select(a.y.greaterThanEqual(m), select(d.y.greaterThan(0), float(2), float(3)), select(d.z.greaterThan(0), float(4), float(5)))).toVar();
      // Right and up of each face, matching the cameras above.
      const q = select(id.lessThan(0.5), vec2(d.z, d.y), select(id.lessThan(1.5), vec2(d.z.negate(), d.y), select(id.lessThan(2.5), vec2(d.x, d.z), select(id.lessThan(3.5), vec2(d.x, d.z.negate()), select(id.lessThan(4.5), vec2(d.x.negate(), d.y), vec2(d.x, d.y)))))).div(m);
      const uv0 = vec2(q.x, q.y.negate()).mul(this.lampProj.x).mul(0.5).add(0.5).toVar();
      const w = m.mul(0.985).sub(0.012), ndc = this.lampProj.y.negate().mul(w).add(this.lampProj.z).div(w);
      const ref = select(this.lampProj.w.greaterThan(0.5), ndc, ndc.mul(0.5).add(0.5)).toVar();
      const s = float(0).toVar(), F = this.face, rot = rnd.mul(6.2831853);
      Loop({ start: int(0), end: int(12), type: 'int', condition: '<', name: 'li' }, ({ li }: N) => {
        const r = sqrt(float(li).add(0.5).div(12)).mul(0.0105).add(0.0008), an = float(li).mul(2.399963).add(rot);
        const c = clamp(uv0.add(vec2(cos(an), sin(an)).mul(r)), 0.002, 0.998).mul(F).add(vec2(id.mul(F), this.size * 2 + k * F));
        const z = textureLoad(this.depth, ivec2(c)).x;
        s.addAssign(this.reversed ? step(z, ref) : step(ref, z));
      });
      return s.div(12);
    })();
  }

  private read(p: N): N {
    const d = textureLoad(this.depth, ivec2(p)).x;
    return this.reversed ? float(1).sub(d) : d;
  }

  /** Projects into the finest cascade that contains the point. Returns (u, v, z, cascade) and its info. */
  private locate(wp: N, dither: N, pad: number) {
    const q = vec4(0, 0, 0, 3).toVar(), info = vec3(0).toVar();
    const pick = (i: number): N => {
      const c = this.cascades[i];
      const p = c.mat.mul(vec4(wp, 1)).xyz.toVar();
      const e = max(abs(p.x.sub(0.5)), abs(p.y.sub(0.5)));
      const lim = float(0.5).sub(float(pad).div(c.info.z)).sub(dither.mul(i < 3 ? 0.05 : 0.0));
      return { p, inside: e.lessThan(lim), info: c.info };
    };
    const a = pick(0);
    If(a.inside, () => { q.assign(vec4(a.p, 0)); info.assign(a.info); }).Else(() => {
      const b = pick(1);
      If(b.inside, () => { q.assign(vec4(b.p, 1)); info.assign(b.info); }).Else(() => {
        const c = pick(2);
        If(c.inside, () => { q.assign(vec4(c.p, 2)); info.assign(c.info); }).Else(() => {
          const d = pick(3);
          q.assign(vec4(d.p, 3)); info.assign(d.info);
        });
      });
    });
    return { q, info };
  }

  /**
   * Soft shadow at a world position, 1 = lit. `n` is the geometric normal (pass the light direction for
   * foliage), `rnd` a per-pixel random in 0..1.
   */
  soft(wpIn: N, n: N, rnd: N): N {
    return Fn(() => {
      const { q, info } = this.locate(wpIn, rnd, 0.6);
      const texel = info.x, range = info.y, width = info.z;
      const tile = vec2(q.w.mod(2), floor(q.w.mul(0.5))).mul(this.size).toVar();
      const lo = tile.add(1), hi = tile.add(this.size - 2);
      const L = U.lightDir;
      const nl = clamp(dot(n, L), 0.08, 1).toVar();
      // Normal offset against acne, plus the slope of the receiver plane across the kernel.
      const p = this.offset(q, n, texel.mul(float(1).sub(nl)).mul(1.6).add(texel.mul(0.35)), width).toVar();
      const right = this.axis(0, q.w), up = this.axis(1, q.w);
      const slope = clamp(vec2(dot(n, right), dot(n, up)).div(nl), -2.5, 2.5).toVar();
      const bias = texel.mul(0.9).div(range).toVar();
      const rot = rnd.mul(6.2831853).toVar();
      const base = p.xy.mul(this.size).add(tile).toVar();

      // Blocker search
      const S = this.taps.search;
      const reach = min(max(float(0.32), texel.mul(5)), float(1.2)).toVar();
      const sum = float(0).toVar(), cnt = float(0).toVar();
      Loop(S, ({ i }: N) => {
        const r = sqrt(float(i).add(0.5).div(S)).mul(reach), a = float(i).mul(2.399963).add(rot);
        const o = vec2(cos(a), sin(a)).mul(r).toVar();
        const z = this.read(clamp(base.add(o.div(texel)), lo, hi)).toVar();
        const zr = min(p.z.add(dot(slope, o.mul(vec2(1, -1))).div(range)).sub(bias), 0.9998).toVar();
        const hit = step(z, zr);
        sum.addAssign(z.mul(hit));
        cnt.addAssign(hit);
      });
      const lit = float(1).toVar();
      If(cnt.greaterThan(0.5), () => {
        const gap = max(p.z.sub(sum.div(cnt)), 0).mul(range);
        // The sun is 0.53 degrees across; slightly widened for thin haze.
        const pen = clamp(gap.mul(0.0116), texel.mul(1.15), reach).toVar();
        const F = this.taps.filter;
        const acc = float(0).toVar();
        Loop(F, ({ i }: N) => {
          const r = sqrt(float(i).add(0.5).div(F)).mul(pen), a = float(i).mul(2.399963).add(rot);
          const o = vec2(cos(a), sin(a)).mul(r).toVar();
          const z = this.read(clamp(base.add(o.div(texel)), lo, hi));
          const zr = min(p.z.add(dot(slope, o.mul(vec2(1, -1))).div(range)).sub(bias), 0.9998);
          acc.addAssign(step(zr, z));
        });
        lit.assign(acc.div(F));
      });
      // Outside the last cascade everything is lit.
      const e = max(abs(q.x.sub(0.5)), abs(q.y.sub(0.5)));
      return mix(lit, float(1), smoothstep(0.47, 0.5, e).mul(step(2.5, q.w)));
    })();
  }

  /** One-tap visibility for volumetrics. */
  hard(wp: N, rnd: N): N {
    return Fn(() => {
      const { q } = this.locate(wp, rnd, 0.05);
      const tile = vec2(q.w.mod(2), floor(q.w.mul(0.5))).mul(this.size);
      const z = this.read(clamp(q.xy.mul(this.size).add(tile), tile.add(1), tile.add(this.size - 2)));
      const e = max(abs(q.x.sub(0.5)), abs(q.y.sub(0.5)));
      return max(step(min(q.z.sub(0.0006), 0.9998), z), step(0.5, e));
    })();
  }

  private axis(k: 0 | 1, c: N): N {
    // Rows of the world -> uv matrix are the light-space axes scaled by 1 / width.
    const row = (i: number): N => {
      const m = this.cascades[i].mat, w = this.cascades[i].info.z;
      return vec3(m.element(int(0)).element(int(k)), m.element(int(1)).element(int(k)), m.element(int(2)).element(int(k))).mul(w).mul(k ? -1 : 1);
    };
    void c;
    return row(0); // all cascades share the same orientation
  }

  private offset(q: N, n: N, amount: N, width: N): N {
    const right = this.axis(0, q.w), up = this.axis(1, q.w);
    return vec3(q.x.add(dot(n, right).mul(amount).div(width)), q.y.sub(dot(n, up).mul(amount).div(width)), q.z);
  }
}
void select;
