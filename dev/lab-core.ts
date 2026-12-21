// Exercises the risky parts of the pipeline: mixed-format MRT, depth-only atlas with viewports,
// volume and array targets, mipmaps, shader functions, and orientation conventions.
import * as THREE from 'three/webgpu';
import { Pass, makeRT, makeRT3D } from '../src/gfx/pass';
import { fbm2, ridged2, worley2, gnoise3 } from '../src/gfx/noise';
import { Fn, If, attribute, float, int, outputStruct, screenUV, texture, texture3D, textureLoad, uniform, uv, vec2, vec3, vec4, ivec2, type N } from '../src/gfx/tsl';
import type { LabCtx } from './lab';

export default async function ({ renderer }: LabCtx) {
  const r = renderer;
  // noise bake -> R32F
  const n = makeRT(256, 256, { type: THREE.FloatType, format: THREE.RedFormat, wrap: 'repeat', name: 'n' });
  new Pass('n', vec4(fbm2(uv().mul(8), vec2(8), int(5), float(0.5), float(1)).mul(0.5).add(0.5), 0, 0, 1)).render(r, n);
  // array with mips
  const arr = makeRT(256, 256, { type: THREE.UnsignedByteType, layers: 3, mips: true, wrap: 'repeat', name: 'arr' });
  new Pass('a0', vec4(vec3(ridged2(uv().mul(6), vec2(6), int(5), float(0.5), float(2))), 1)).render(r, arr, 0);
  new Pass('a1', vec4(worley2(uv().mul(8), vec2(8), float(1), float(3)).xyz, 1)).render(r, arr, 1);
  new Pass('a2', vec4(uv(), 0, 1)).render(r, arr, 2);
  // volume
  const vol = makeRT3D(32, 32, 32, { type: THREE.UnsignedByteType, wrap: 'repeat', name: 'vol' });
  const uz = uniform(0);
  const pv = new Pass('v', vec4(gnoise3(vec3(uv().mul(4), uz.mul(4)), float(4)).mul(0.5).add(0.5), uz, 0, 1));
  for (let z = 0; z < 32; z++) { (uz as N).value = (z + 0.5) / 32; pv.render(r, vol as unknown as THREE.RenderTarget, z); }

  // G-buffer style MRT with mixed formats and an instanced triangle with our own matrices
  const dt = new THREE.DepthTexture(512, 512, THREE.FloatType);
  const gb = makeRT(512, 512, { count: 3, depthTexture: dt, filter: 'nearest', name: 'g' });
  gb.textures[0].type = THREE.UnsignedByteType;
  const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
  cam.coordinateSystem = r.coordinateSystem;
  (cam as N)._reversedDepth = r.reversedDepthBuffer;
  cam.position.set(0, 0, 5); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const vp = uniform(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 0, 1.5, 0]), 3));
  g.setAttribute('ip', new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 0, 0.5, -0.5, 1, -0.5, -1, 2]), 3));
  g.instanceCount = 3;
  const m = new THREE.NodeMaterial();
  m.side = THREE.DoubleSide;
  const wp = attribute('position', 'vec3').add(attribute('ip', 'vec3'));
  m.vertexNode = vp.mul(vec4(wp, 1));
  m.fragmentNode = outputStruct(vec4(attribute('ip', 'vec3').mul(0.4).add(0.5), 1), vec4(0, 0, 1, 0.5), vec4(1, 0, 1, 0));
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(mesh);
  r.autoClear = true;
  r.setRenderTarget(gb); r.render(scene, cam);

  // depth-only atlas: two viewports
  const sd = new THREE.DepthTexture(512, 512, THREE.FloatType);
  const atlas = new THREE.RenderTarget(512, 512, { count: 0, depthTexture: sd } as N);
  const sm = new THREE.NodeMaterial(); sm.side = THREE.DoubleSide; sm.vertexNode = m.vertexNode; sm.fragmentNode = vec4(0);
  const sscene = new THREE.Scene(); const smesh = new THREE.Mesh(g, sm); smesh.frustumCulled = false; sscene.add(smesh);
  atlas.viewport.set(0, 0, 256, 256);
  r.setRenderTarget(atlas); r.render(sscene, cam);
  r.autoClear = false;
  atlas.viewport.set(256, 256, 256, 256);
  r.setRenderTarget(atlas); r.render(sscene, cam);

  // contact sheet
  const P = cam.projectionMatrix.elements;
  const dp = uniform(new THREE.Vector3(P[10], P[14], r.coordinateSystem === THREE.WebGPUCoordinateSystem || r.reversedDepthBuffer ? 1 : 0));
  const sheet = Fn(() => {
    const p = screenUV.mul(3).toVar();
    const c = p.floor().toVar();
    const q = p.fract().toVar();
    const id = c.x.add(c.y.mul(3)).toVar();
    const o = vec3(0).toVar();
    If(id.lessThan(0.5), () => { o.assign(vec3(texture(n.texture, q).x)); })
      .ElseIf(id.lessThan(1.5), () => { o.assign(texture(arr.texture, q.mul(2)).depth(int(0)).xyz); })
      .ElseIf(id.lessThan(2.5), () => { o.assign(texture(arr.texture, q).depth(int(1)).xyz); })
      .ElseIf(id.lessThan(3.5), () => { o.assign(texture(arr.texture, q).depth(int(2)).level(float(5)).xyz); })
      .ElseIf(id.lessThan(4.5), () => { o.assign(vec3(texture3D(vol.texture as N, vec3(q, 0.3)).x)); })
      .ElseIf(id.lessThan(5.5), () => { o.assign(texture(gb.textures[0], q).xyz); })
      .ElseIf(id.lessThan(6.5), () => {
        const d = textureLoad(gb.depthTexture as N, ivec2(q.mul(512))).x;
        const ndc = dp.z.greaterThan(0.5).select(d, d.mul(2).sub(1));
        o.assign(vec3(dp.y.div(ndc.add(dp.x)).div(8)));
      })
      .ElseIf(id.lessThan(7.5), () => { o.assign(vec3(textureLoad(sd as N, ivec2(q.mul(512))).x.mul(20).fract())); })
      .Else(() => { o.assign(vec3(q, 0)); });
    return vec4(o, 1);
  })();
  new Pass('sheet', sheet).render(r, null);
  return 'core ok';
}
