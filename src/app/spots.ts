// Named views. The first eight are the ones every build step is judged from.
import type { Spot } from '../world/layout';

export const SPOTS: Record<string, Spot> = {
  // The eight review views
  'cove-sunrise': { x: 70.5, z: 80, eye: 1.62, look: [140, 3.2, 62], hour: 6.12, fov: 60 },
  'waterfall-noon': { x: 38.5, z: 25.5, eye: 1.62, look: [14, 10.2, 11.5], hour: 12.1, fov: 66 },
  'oak-golden': { x: -61, z: -20.5, eye: 1.62, look: [-88, 52.5, -28], hour: 17.65, fov: 62 },
  'forest-shafts': { x: 62, z: -88, eye: 1.62, look: [92, 28.5, -80], hour: 7.5, fov: 64 },
  'beach-moon': { x: 66, z: 64, eye: 1.62, look: [140, 5.5, 100], hour: 21.6, fov: 58 },
  'pool-under': { x: 29.5, z: 20.5, y: 3.05, look: [18, 3.6, 11], hour: 12.1, fov: 72 },
  'island-cliff': { x: 143, z: 171, eye: 2.2, look: [-22, 14, 10], hour: 9.6, fov: 58 },
  'phone': { x: 64, z: 92, eye: 1.62, look: [96, 6, 40], hour: 16.2, fov: 68 },
  // Extra angles
  'arch-dusk': { x: -3, z: 131, eye: 1.62, look: [40, 26, 100], hour: 18.15, fov: 58 },
  'cliff-sea': { x: 176, z: -8, eye: 1.7, look: [205, 8, 60], hour: 10.5, fov: 62 },
  'meadow': { x: -36, z: 58, eye: 1.2, look: [-88, 44, -20], hour: 15.5, fov: 58 },
  'aerial': { x: 235, z: 215, y: 118, look: [0, 8, 0], hour: 10.2, fov: 50 },
};
