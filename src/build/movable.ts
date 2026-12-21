// A prop someone can pick up: one mesh with its own placement, now and one frame ago.
import * as THREE from 'three/webgpu';
import { uniform, vec4, type N } from '../gfx/tsl';
import type { Shadows } from '../gfx/shadows';
import type { Surfaces } from '../world/surfaces';
import type { Kit } from './kit';
import { propMesh } from './prop';

const AWAY = new THREE.Matrix4().makeTranslation(0, -80, 0);

export class Movable {
  readonly at = new THREE.Matrix4().copy(AWAY);
  private readonly now = uniform(new THREE.Matrix4().copy(AWAY)) as N;
  private readonly old = uniform(new THREE.Matrix4().copy(AWAY)) as N;

  constructor(name: string, kit: Kit, s: Surfaces, scene: THREE.Scene, shadows: Shadows, cascades = [0, 1]) {
    propMesh(name, kit, s, scene, shadows, cascades, { lamp: true, ride: (p, w) => this.now.mul(vec4(p, w)).xyz, rode: (p) => this.old.mul(vec4(p, 1)).xyz });
  }

  hide() { this.at.copy(AWAY); }

  /** Origin at `p`, own y axis along `up`, own x axis towards `front`. */
  put(p: THREE.Vector3, up: THREE.Vector3, front: THREE.Vector3) {
    const y = up.clone().normalize(), z = front.clone().cross(y).normalize(), x = y.clone().cross(z);
    this.at.makeBasis(x, y, z).setPosition(p);
  }

  /** Call once per frame, after everything has been placed. */
  tick() {
    const jumped = this.now.value.elements[13] < -40 || this.at.elements[13] < -40;
    this.old.value.copy(jumped ? this.at : this.now.value); this.now.value.copy(this.at);
  }
}
