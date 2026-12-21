// Uniforms every pass shares. They live in one group, so they are uploaded once per render call.
import * as THREE from 'three/webgpu';
import { frameGroup, renderGroup, uniform, type N } from './tsl';

const u = (v: unknown): N => (uniform as N)(v).setGroup(renderGroup);
const f = (v: unknown): N => (uniform as N)(v).setGroup(frameGroup ?? renderGroup);
void f;

export const U = {
  time: u(0),
  prevTime: u(0),
  dt: u(1 / 60),
  frame: u(0),

  camPos: u(new THREE.Vector3()),
  prevCamPos: u(new THREE.Vector3()),
  /** World-space view rays: `camPos + (rayBase + rayX * uv.x + rayY * uv.y) * linearDepth`. */
  rayBase: u(new THREE.Vector3()),
  rayX: u(new THREE.Vector3()),
  rayY: u(new THREE.Vector3()),
  camFwd: u(new THREE.Vector3()),
  view: u(new THREE.Matrix4()),
  viewProj: u(new THREE.Matrix4()),
  viewProjClean: u(new THREE.Matrix4()),
  prevViewProj: u(new THREE.Matrix4()),
  /** (A, B, isZeroToOne) from the projection matrix: `linearDepth = B / (ndcZ + A)`. */
  depthParams: u(new THREE.Vector3()),
  jitter: u(new THREE.Vector2()),
  prevJitter: u(new THREE.Vector2()),
  res: u(new THREE.Vector2(1, 1)),
  invRes: u(new THREE.Vector2(1, 1)),
  tanHalfFov: u(1),

  /** Whichever of sun and moon lights the scene: direction towards it, and its illuminance at the ground. */
  lightDir: u(new THREE.Vector3(0, 1, 0)),
  lightColor: u(new THREE.Color(1, 1, 1)),
  sunDir: u(new THREE.Vector3(0, 1, 0)),
  sunColor: u(new THREE.Color(1, 1, 1)),
  moonDir: u(new THREE.Vector3(0, 1, 0)),
  moonColor: u(new THREE.Color(0, 0, 0)),
  /** 0 by day, 1 at night. */
  night: u(0),

  /** Unit wind direction (xz) and strength 0..1. */
  windDir: u(new THREE.Vector2(0.86, 0.51)),
  wind: u(0.45),

  /** 1 while the camera is below a water surface. */
  underwater: u(0),
  /** Height of the water surface above the camera while submerged. */
  waterLevel: u(0),
};
