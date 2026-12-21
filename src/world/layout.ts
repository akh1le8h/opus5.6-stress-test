// The cove, placed by hand. x = east (inland), z = south, y = up, metres, mean sea level 0.
// The open sea and the sunset are to the west. Pure data: shared with the generator workers.

/** Side of the detailed heightfield, centred on the origin, and its samples per side (6 cm apart). */
export const WORLD = 128;
export const HRES = 2048;
/** Coarse surroundings: headlands and hills that close the view. */
export const FAR = 1536;
export const FRES = 768;

/** Waterline from north to south; the sea lies to its west. */
export const SHORE: [number, number][] = [
  [-700, -900], [-520, -620], [-400, -470], [-345, -345], [-275, -262], [-205, -232], [-138, -206], [-78, -165], [-50, -116],
  [-37, -76], [-30.5, -52], [-25, -37], [-19, -27.4], [-14.6, -20.6], [-9.8, -14.4], [-6.4, -8], [-4.6, -1.5], [-4.4, 5],
  [-5.6, 11], [-8.7, 16.9], [-13.2, 21.8], [-18.8, 26.2], [-25.4, 32.4], [-31.5, 44], [-38, 62], [-55, 97], [-92, 142],
  [-168, 188], [-224, 214], [-196, 268], [-168, 350], [-230, 520], [-420, 900],
];

/** Hero rocks: x, z, horizontal radius, height above the ground, squash along its yaw, yaw, seed. */
export interface RockSpec { x: number; z: number; r: number; h: number; asp: number; yaw: number; seed: number }
const rock = (x: number, z: number, r: number, h: number, asp: number, yaw: number, seed: number): RockSpec => ({ x, z, r, h, asp, yaw, seed });
export const ROCKS: RockSpec[] = [
  // northern horn
  rock(-17.4, -23.6, 3.3, 3.5, 0.78, 0.5, 11), rock(-14.0, -20.9, 1.9, 1.75, 0.8, 2.0, 12), rock(-20.8, -19.6, 2.1, 1.7, 0.7, 1.2, 13),
  rock(-12.2, -24.0, 2.2, 2.5, 0.85, 0.2, 14), rock(-17.5, -17.0, 1.05, 0.95, 0.75, 0.9, 15), rock(-23.9, -24.8, 2.6, 2.5, 0.7, 2.6, 16),
  rock(-9.4, -21.3, 1.0, 0.75, 0.8, 1.7, 17), rock(-25.6, -20.4, 1.3, 0.95, 0.8, 0.3, 18),
  // southern horn
  rock(-15.2, 24.6, 2.8, 2.9, 0.75, 2.7, 21), rock(-11.3, 21.2, 1.45, 1.25, 0.8, 0.8, 22), rock(-18.9, 21.8, 1.9, 1.55, 0.72, 1.9, 23),
  rock(-15.6, 18.6, 0.95, 0.7, 0.8, 0.1, 24), rock(-21.8, 27.0, 2.5, 2.2, 0.8, 1.1, 25), rock(-10.6, 25.4, 1.6, 1.7, 0.8, 2.2, 26),
  // in the shallows and on the sand
  rock(-9.4, -3.7, 1.5, 1.3, 0.7, 2.4, 31), rock(-7.7, -2.0, 0.7, 0.6, 0.85, 0.6, 32), rock(-11.2, 4.4, 1.05, 0.95, 0.72, 1.4, 33),
  rock(-4.0, 8.6, 0.78, 0.62, 0.8, 2.9, 34), rock(-3.1, 9.7, 0.36, 0.3, 0.8, 1.0, 35),
  // on the bank
  rock(6.4, 20.8, 1.25, 1.0, 0.78, 0.4, 41), rock(14.6, 7.2, 1.35, 1.05, 0.75, 2.1, 42), rock(5.2, -2.4, 0.62, 0.45, 0.8, 1.3, 43),
];

export const TREE = { x: 3.9, z: 16.3 };
/** Floor plan of the hut: centre, yaw, inner size, floor height. The porch runs along the west side. */
export const HUT = { x: 8.6, z: -11, yaw: 0.06, w: 6, d: 8, porch: 2.1, floor: 1.72 };
export const JETTY = { x0: -1.4, z0: -10.7, x1: -16.2, z1: -9.3, width: 1.5, deck: 0.92 };
/** Moored boat: centre and heading; its bow (+x in its own frame) points out to sea. */
export const BOAT = { x: -12.6, z: -7.35, yaw: 3.05 };
export const LAUNDRY = { x0: 4.9, z0: -4.6, x1: 11.4, z1: -3.4 };

/** Trodden sand and earth: x, z. */
export const PATHS: [number, number][][] = [
  [[5.4, -10.9], [3.2, -10.8], [1.0, -10.8], [-1.4, -10.7]],
  [[3.1, -10.4], [2.2, -7.6], [1.4, -3.6], [0.8, 1.5], [0.2, 7], [-0.4, 12]],
  [[3.4, -9.4], [5.2, -5.6], [8.0, -4.6], [11.2, -4.2]],
];

/** Area covered by the shallow-water simulation (square). */
export const SURF = { x0: -48, z0: -27, size: 54 };

/** Where the player may walk or swim. */
export const BOUNDS = { x0: -24, x1: 24, z0: -24.5, z1: 25 };

export interface Spot {
  x: number; z: number; eye?: number; y?: number;
  /** Point looked at. */
  look: [number, number, number];
  hour: number;
  fov?: number;
}
