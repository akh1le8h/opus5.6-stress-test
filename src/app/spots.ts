// Named views. The first seven are the ones every build step is judged from.
import type { Spot } from '../world/layout';

export const SPOTS: Record<string, Spot> = {
  'cove-wide': { x: 10.2, z: 20.4, eye: 1.7, look: [-6.5, 1.5, -4], hour: 18.35, fov: 52 },
  'shore-close': { x: -2.6, z: 1.6, eye: 0.62, look: [-6.4, 0.02, -1.6], hour: 18.2, fov: 42 },
  'tree-sun': { x: 9.4, z: 18.6, eye: 1.25, look: [-2, 3.3, 14.4], hour: 18.55, fov: 56 },
  'hut-inside': { x: 10.6, z: -8.2, y: 3.32, look: [5.4, 2.7, -13.2], hour: 17.6, fov: 66 },
  'wildlife': { x: -1.6, z: -3.2, eye: 0.35, look: [-4.0, 0.25, -4.6], hour: 17.9, fov: 34 },
  'porch-sunset': { x: 6.6, z: -5.6, eye: 1.7, look: [3.6, 2.2, -12], hour: 19.05, fov: 46 },
  'cove-night': { x: 2.2, z: 7.6, eye: 1.7, look: [4.5, 1.9, -11], hour: 21.4, fov: 56 },
  // Extra angles
  'beach-noon': { x: 1.4, z: 9.5, eye: 1.65, look: [-9, 0.4, -9], hour: 13, fov: 60 },
  'from-sea': { x: -15, z: 3.5, eye: 2.4, look: [6, 1.8, -6], hour: 17.8, fov: 52 },
  'above': { x: -30, z: 30, y: 26, look: [2, 0, -2], hour: 17.2, fov: 50 },
  'phone': { x: 1.2, z: 12.4, eye: 1.65, look: [-7.5, 1.0, -6], hour: 18.3, fov: 62 },
};
