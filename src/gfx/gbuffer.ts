// G-buffer layout and the material wrapper every opaque surface uses.
//   0  rgba8     sqrt(albedo), ambient occlusion
//   1  rgba16f   world normal, roughness
//   2  rgba16f   object motion (uv units, camera motion excluded), translucency, F0
//   depth 32f    reversed where supported
import * as THREE from 'three/webgpu';
import { Discard, float, Fn, max, normalize, outputStruct, select, sqrt, varying, vec2, vec4, type N } from './tsl';
import { makeRT, type RT } from './pass';
import { U } from './frame';

export interface Surface {
  albedo: N;
  normal: N;
  rough: N;
  ao?: N;
  /** 0 opaque, 1 thin leaf. */
  trans?: N;
  f0?: N;
}

export interface SurfaceMaterial {
  name: string;
  /** World position (vertex stage). */
  position: N;
  /** World position one frame earlier; omit for static geometry. */
  prevPosition?: N;
  surface: () => Surface;
  /** Coverage 0..1; fragments below `cut` are dropped. */
  alpha?: N;
  cut?: N;
  side?: THREE.Side;
}

export function makeGBuffer(w: number, h: number): RT {
  const depth = new THREE.DepthTexture(w, h, THREE.FloatType);
  const rt = makeRT(w, h, { count: 3, filter: 'nearest', depthTexture: depth, name: 'gbuffer' });
  rt.textures[0].type = THREE.UnsignedByteType;
  return rt;
}

function base(name: string, side: THREE.Side) {
  const m = new THREE.NodeMaterial();
  m.name = name;
  m.fog = false;
  m.lights = false;
  m.side = side;
  return m;
}

/** Material that writes the G-buffer. */
export function surfaceMaterial(o: SurfaceMaterial): THREE.NodeMaterial {
  const m = base(o.name, o.side ?? THREE.FrontSide);
  m.vertexNode = U.viewProj.mul(vec4(o.position, 1));

  let motion: N = vec2(0);
  if (o.prevPosition) {
    // Motion of the object itself: where this point was, minus where it would have been had it stood still.
    const a = varying(U.prevViewProj.mul(vec4(o.position, 1)));
    const b = varying(U.prevViewProj.mul(vec4(o.prevPosition, 1)));
    motion = a.xy.div(max(a.w, 1e-4)).sub(b.xy.div(max(b.w, 1e-4))).mul(vec2(0.5, -0.5));
  }

  const out = (i: 0 | 1 | 2) => {
    const s = o.surface();
    if (i === 0) return vec4(sqrt(max(s.albedo, 0)), s.ao ?? float(1));
    if (i === 1) return vec4(normalize(s.normal), s.rough);
    return vec4(motion, s.trans ?? float(0), s.f0 ?? float(0.04));
  };
  if (o.alpha) {
    const kill = Fn(() => {
      Discard(o.alpha.lessThan(o.cut ?? 0.5));
      return out(0);
    })();
    m.fragmentNode = outputStruct(kill, out(1), out(2));
  } else {
    m.fragmentNode = outputStruct(out(0), out(1), out(2));
  }
  return m;
}

/** Depth-only twin for the shadow atlas. */
export function shadowMaterial(name: string, clip: N, side: THREE.Side = THREE.DoubleSide, alpha?: N, cut?: N): THREE.NodeMaterial {
  const m = base(`${name}.shadow`, side);
  m.vertexNode = clip;
  m.fragmentNode = alpha
    ? Fn(() => { Discard(alpha.lessThan(cut ?? 0.5)); return vec4(0); })()
    : vec4(0);
  return m;
}
void select;
