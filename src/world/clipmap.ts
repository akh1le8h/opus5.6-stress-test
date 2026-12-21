// Nested square grids centred on the camera. Each level doubles the cell size; vertices slide onto
// the coarser grid before a level ends, so there are no cracks and no popping.
import * as THREE from 'three/webgpu';
import { abs, attribute, fract, max, smoothstep, uniform, type N } from '../gfx/tsl';
import { U } from '../gfx/frame';

export class Clipmap {
  readonly levels: { cell: number; half: number }[] = [];
  private readonly full: THREE.BufferGeometry;
  private readonly rings: THREE.BufferGeometry[] = [];
  private readonly sets: THREE.Mesh[][] = [];
  /** World xz of the vertex (vertex stage). */
  readonly xz: N;
  /** Cell size of the level being drawn. */
  readonly cell: N;

  constructor(n: number, count: number, readonly cell0: number) {
    const verts = new Float32Array((n + 1) * (n + 1) * 3);
    for (let j = 0, k = 0; j <= n; j++) for (let i = 0; i <= n; i++) { verts[k++] = i - n / 2; verts[k++] = 0; verts[k++] = j - n / 2; }
    const pos = new THREE.BufferAttribute(verts, 3);
    const make = (skip: (i: number, j: number) => boolean) => {
      const idx: number[] = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        if (skip(i - n / 2, j - n / 2)) continue;
        const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
        // Alternate the diagonal so ridges in either direction look the same.
        if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', pos);
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
      return g;
    };
    const q = n / 4;
    this.full = make(() => false);
    for (let k = 0; k < 4; k++) {
      const ox = k & 1, oz = k >> 1;
      this.rings.push(make((i, j) => i >= ox - q && i < ox + q && j >= oz - q && j < oz + q));
    }
    for (let l = 0; l < count; l++) this.levels.push({ cell: cell0 * 2 ** l, half: (cell0 * 2 ** l * n) / 2 });

    this.cell = (uniform(1) as N).onObjectUpdate((f: { object: THREE.Object3D }) => f.object.userData.cell);
    const g = attribute('position', 'vec3').xz;
    // Snapped on the CPU: float32 rounding in the shader could disagree and open a crack.
    const origin = (uniform(new THREE.Vector2()) as N).onObjectUpdate((f: { object: THREE.Object3D }) => f.object.userData.origin);
    const raw = origin.add(g.mul(this.cell));
    const d = abs(raw.sub(U.camPos.xz)).div(this.cell.mul(n / 2));
    const a = smoothstep(0.72, 0.92, max(d.x, d.y));
    this.xz = origin.add(g.sub(fract(g.mul(0.5)).mul(2).mul(a)).mul(this.cell));
  }

  /** Meshes for one material, one per level. */
  meshes(material: THREE.Material, from = 0, to = this.levels.length): THREE.Mesh[] {
    const set = this.levels.slice(from, to).map((lv, i) => {
      const m = new THREE.Mesh(i + from === 0 ? this.full : this.rings[0], material);
      m.userData.cell = lv.cell;
      m.userData.level = i + from;
      m.userData.origin = new THREE.Vector2();
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      return m;
    });
    // A set that starts further out needs a solid first level.
    if (from > 0) set[0].geometry = this.full;
    this.sets.push(set);
    return set;
  }

  /** Picks the ring variant that leaves exactly the hole the finer level fills. */
  update(cam: THREE.Vector3) {
    const off = this.levels.map(({ cell }, l) => {
      if (l === 0) return 0;
      const c = this.levels[l - 1].cell * 2, o = cell * 2;
      const dx = Math.round((Math.floor(cam.x / c) * c - Math.floor(cam.x / o) * o) / cell);
      const dz = Math.round((Math.floor(cam.z / c) * c - Math.floor(cam.z / o) * o) / cell);
      return dx + dz * 2;
    });
    for (const set of this.sets) for (const m of set) {
      const l = m.userData.level as number, s = this.levels[l].cell * 2;
      (m.userData.origin as THREE.Vector2).set(Math.floor(cam.x / s) * s, Math.floor(cam.z / s) * s);
      if (l > 0 && m.geometry !== this.full) m.geometry = this.rings[off[l]];
    }
  }
}
