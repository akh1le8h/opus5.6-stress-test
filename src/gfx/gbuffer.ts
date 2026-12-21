// G-buffer layout and the material wrapper every opaque surface uses.
//   0  rgba8     sqrt(albedo), ambient occlusion
//   1  rgba16f   world normal, roughness
//   2  rgba16f   object motion (uv units, camera motion excluded), translucency, F0
//   depth 32f    reversed where supported
import * as THREE from 'three/webgpu';
import { Discard, float, Fn, max, normalize, outputStruct, sqrt, varyingProperty, vec2, vec4, type N } from './tsl';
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
  /** World position (vertex stage), for geometry that needs no program of its own. */
  position?: N;
  /** Vertex program: returns the world position now and one frame earlier, and may assign varyings. */
  vertex?: () => { position: N; prev: N };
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
  let motion: N = vec2(0);
  if (o.vertex) {
    // Motion of the object itself: where this point was, minus where it would have been had it stood still.
    const a = varyingProperty('vec3', 'vMotionA'), b = varyingProperty('vec3', 'vMotionB');
    m.vertexNode = Fn(() => {
      const v = o.vertex!();
      a.assign(U.prevViewProj.mul(vec4(v.position, 1)).xyw);
      b.assign(U.prevViewProj.mul(vec4(v.prev, 1)).xyw);
      return U.viewProj.mul(vec4(v.position, 1));
    })();
    motion = a.xy.div(max(a.z, 1e-4)).sub(b.xy.div(max(b.z, 1e-4))).mul(vec2(0.5, -0.5));
  } else {
    m.vertexNode = U.viewProj.mul(vec4(o.position, 1));
  }

  // The surface is evaluated once and its results fan out to the three targets.
  const g1 = vec4(0).toVar(), g2 = vec4(0).toVar();
  const g0 = Fn(() => {
    if (o.alpha) Discard(o.alpha.lessThan(o.cut ?? 0.5));
    const s = o.surface();
    g1.assign(vec4(normalize(s.normal), s.rough));
    g2.assign(vec4(motion, s.trans ?? float(0), s.f0 ?? float(0.04)));
    return vec4(sqrt(max(s.albedo, 0)), s.ao ?? float(1));
  })();
  m.fragmentNode = outputStruct(g0, g1, g2);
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
