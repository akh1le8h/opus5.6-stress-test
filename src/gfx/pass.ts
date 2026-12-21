import * as THREE from 'three/webgpu';
import { outputStruct, type N } from './tsl';

export type Renderer = THREE.WebGPURenderer;
export type RT = THREE.RenderTarget;

/** A full-screen draw: one fragment program, any number of outputs. */
export class Pass {
  readonly material: THREE.NodeMaterial;
  private readonly quad: THREE.QuadMesh;

  constructor(name: string, frag: N | N[], blend?: (m: THREE.NodeMaterial) => void) {
    const m = new THREE.NodeMaterial();
    m.name = name;
    m.fragmentNode = Array.isArray(frag) ? outputStruct(...frag) : frag;
    m.depthTest = false;
    m.depthWrite = false;
    m.fog = false;
    m.lights = false;
    m.toneMapped = false;
    m.blending = THREE.NoBlending;
    blend?.(m);
    this.material = m;
    this.quad = new THREE.QuadMesh(m);
    this.quad.name = name;
  }

  render(r: Renderer, target: RT | null, layer = 0, mip = 0) {
    r.setRenderTarget(target, layer, mip);
    this.quad.render(r);
  }

  dispose() {
    this.material.dispose();
  }
}

export interface TexOpts {
  type?: THREE.TextureDataType;
  format?: THREE.PixelFormat;
  filter?: 'linear' | 'nearest';
  wrap?: 'clamp' | 'repeat';
  mips?: boolean;
  count?: number;
  layers?: number;
  depthTexture?: THREE.DepthTexture | null;
  name?: string;
  anisotropy?: number;
}

function options(o: TexOpts): THREE.RenderTargetOptions {
  const f = o.filter === 'nearest' ? THREE.NearestFilter : THREE.LinearFilter;
  const w = o.wrap === 'repeat' ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return {
    type: o.type ?? THREE.HalfFloatType,
    format: o.format ?? THREE.RGBAFormat,
    magFilter: f,
    minFilter: o.mips ? THREE.LinearMipmapLinearFilter : f,
    generateMipmaps: !!o.mips,
    wrapS: w,
    wrapT: w,
    colorSpace: THREE.NoColorSpace,
    depthBuffer: !!o.depthTexture,
    depthTexture: o.depthTexture ?? null,
    count: o.count ?? 1,
    depth: o.layers ?? 1,
    anisotropy: o.anisotropy ?? 1,
  } as THREE.RenderTargetOptions;
}

/** Render target with explicit formats. `layers > 1` makes a 2D array. */
export function makeRT(w: number, h: number, o: TexOpts = {}): RT {
  const rt = new THREE.RenderTarget(w, h, options(o));
  rt.textures.forEach((t, i) => {
    t.name = o.name ? (rt.textures.length > 1 ? `${o.name}.${i}` : o.name) : '';
  });
  return rt;
}

/** Volume texture that can be rendered slice by slice. */
export function makeRT3D(w: number, h: number, d: number, o: TexOpts = {}): THREE.RenderTarget3D {
  const rt = new THREE.RenderTarget3D(w, h, d, options(o));
  const t = rt.texture as unknown as THREE.Data3DTexture;
  t.name = o.name ?? '';
  t.wrapR = o.wrap === 'repeat' ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return rt;
}

/** Two targets that swap roles, for feedback effects. */
export class PingPong {
  constructor(public read: RT, public write: RT) {}
  static make(w: number, h: number, o: TexOpts = {}) {
    return new PingPong(makeRT(w, h, { ...o, name: `${o.name}.a` }), makeRT(w, h, { ...o, name: `${o.name}.b` }));
  }
  swap() {
    const t = this.read;
    this.read = this.write;
    this.write = t;
  }
  setSize(w: number, h: number) {
    this.read.setSize(w, h);
    this.write.setSize(w, h);
  }
}
