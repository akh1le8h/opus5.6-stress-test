// The showcase film: eight camera moves. Points are [x, height, z] in world metres; heights are above the ground or
// the sea, whichever is higher. `eye` and `at` are smooth curves travelled together, starting and ending at rest.
import { fromHut, fromJetty } from '../world/floor';
import { TREE } from '../world/layout';

/** A fourth value, `true`, makes the height absolute. */
export type Point = [number, number, number, true?];
export interface Move { eye: Point[]; at: Point[]; /** What is sharp; the target unless given. */ sharp?: Point[]; /** Vertical field of view, first and last. */ fov: [number, number]; secs: number; /** Rest at the end, seconds. */ hold?: number }
export interface Shot { name: string; hour: [number, number]; fstop: number; /** Seconds the world runs before the first frame, for people to finish what they were at. */ lead?: number; /** More steps per frame, where things pass close to the lens. */ finer?: number; /** Nothing nearer than this is drawn, metres: grass held aside from the lens. */ near?: number; ev?: number; /** Share of the move spent speeding up, and slowing down. */ ease?: [number, number]; wide: Move; tall: Move }

/** In the hut's own frame, height above the sea. */
const hut = (x: number, y: number, z: number): Point => { const [a, b] = fromHut(x, z); return [a, y, b, true]; };
const jetty = (a: number, h: number, b: number): Point => { const [x, z] = fromJetty(a, b); return [x, h, z]; };
/** Unit direction to the sun on the ground plane at 42 north, declination 17. */
const sun = (hour: number): [number, number] => { const H = ((hour - 12) * Math.PI) / 12, d = (17 * Math.PI) / 180, l = (42 * Math.PI) / 180, x = -Math.cos(d) * Math.sin(H), n = Math.cos(l) * Math.sin(d) - Math.sin(l) * Math.cos(d) * Math.cos(H), k = Math.hypot(x, n); return [x / k, -n / k]; };
/** Part of a circle round the tree, ending where the sun stands behind the trunk. */
const orbit = (hour: number, sweep: number, r0: number, r1: number, h0: number, h1: number, aside: number): Point[] => {
  const [sx, sz] = sun(hour), end = Math.atan2(-sz, -sx) + aside, out: Point[] = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8, a = end - sweep * (1 - t), r = r0 + (r1 - r0) * t; out.push([TREE.x - 0.35 + Math.cos(a) * r, h0 + (h1 - h0) * t, TREE.z + Math.sin(a) * r]); }
  return out;
};

export const SHOTS: Shot[] = [
  { name: '1-from-the-sea', hour: [17.35, 17.4], fstop: 5.6,
    wide: { secs: 10, fov: [36, 34], eye: [[-46, 5.2, 9], [-38, 4.2, 6.5], [-29, 3.2, 4]], at: [[2, 3.6, -3], [2, 3.4, -3], [2, 3.2, -3]] },
    tall: { secs: 7, fov: [46, 44], eye: [[-42, 5, 5], [-35, 4, 3], [-28, 3.2, 1]], at: [[6, 4.6, -7.5], [6, 4.4, -8], [6, 4.2, -8.6]] } },
  { name: '2-grass-to-beach', hour: [18.0, 18.02], fstop: 2, finer: 2, near: 0.55,
    wide: { secs: 10, fov: [42, 46], eye: [[14, 0.62, 12.6], [11, 0.5, 11.9], [8.2, 0.44, 11.6], [5.8, 0.5, 10.6], [3.4, 0.6, 9.2]], at: [[8, 0.2, 11.4], [4, 0.3, 11], [0, 0.4, 9.6], [-5, 0.4, 6.6]], sharp: [[11.6, 0.2, 12], [8.6, 0.2, 11.4], [6.2, 0.2, 11], [3, 0.2, 9], [-3, 0.2, 7]] },
    tall: { secs: 6.8, fov: [54, 58], eye: [[11.6, 0.68, 12.2], [9.8, 0.62, 11.8], [7.8, 0.58, 11.5], [5.9, 0.58, 10.7], [4.4, 0.6, 9.8]], at: [[7, 0.2, 11.4], [3.6, 0.3, 11], [0, 0.4, 9.6], [-5, 0.4, 6.6]], sharp: [[10.8, 0.2, 12], [8.2, 0.2, 11.4], [6, 0.2, 11], [3, 0.2, 9], [-3, 0.2, 7]] } },
  { name: '3-along-the-shore', hour: [17.7, 17.72], fstop: 4,
    wide: { secs: 11, fov: [46, 46], eye: [[-0.4, 0.95, 15.6], [-1.5, 0.75, 11], [-2.1, 0.7, 6], [-2.7, 0.75, 1], [-3.1, 0.9, -3.4]], at: [[-5, 0.1, 9], [-6.2, 0.1, 4.5], [-6.6, 0.1, -1], [-7.6, 0.2, -5.5], [-9.5, 0.5, -10]] },
    tall: { secs: 7, fov: [60, 60], eye: [[-1.0, 0.95, 13], [-1.8, 0.75, 9.5], [-2.2, 0.7, 5], [-2.7, 0.75, 1], [-3.1, 0.9, -2.6]], at: [[-5, 0.1, 7], [-6, 0.1, 3], [-6.4, 0.1, -2], [-7.4, 0.2, -6], [-9, 0.5, -10]] } },
  { name: '4-round-the-tree', hour: [18.42, 18.45], fstop: 4,
    wide: { secs: 11.5, fov: [52, 50], eye: orbit(18.45, 1.9, 9.6, 6.6, 1.5, 1.2, 0.02), at: [[3.4, 2.9, 16.2], [3.4, 2.7, 16.3], [3.5, 2.3, 16.3]] },
    tall: { secs: 7.5, fov: [64, 60], eye: orbit(18.45, 1.5, 9.4, 7, 1.5, 1.2, 0.02), at: [[3.2, 3.4, 16.2], [3.3, 3.2, 16.3], [3.5, 2.8, 16.3]] } },
  { name: '5-to-the-porch', hour: [18.75, 18.77], fstop: 2.8, lead: 12, finer: 1.5,
    wide: { secs: 12, fov: [46, 35], eye: [hut(-12, 2.7, -6.4), hut(-9, 2.95, -5.5), hut(-6.7, 3.1, -4.2), hut(-5.0, 3.05, -2.85), hut(-4.55, 2.75, -1.1), hut(-4.62, 2.38, 0.7), hut(-4.6, 2.72, 2.05)], at: [hut(-3.4, 2.75, -1.5), hut(-3.4, 2.75, -1.5), hut(-3.4, 2.75, -1.4), hut(-3.3, 2.55, -0.8), hut(-3.5, 2.1, 1.6), hut(-3.5, 2.0, 2.6), hut(-3.46, 2.1, 2.76)], sharp: [hut(-3.4, 2.75, -1.5), hut(-3.4, 2.75, -1.5), hut(-3.4, 2.75, -1.5), hut(-3.4, 2.6, -1.2), hut(-3.45, 2.1, 1.9), hut(-3.55, 2.08, 2.75)] },
    tall: { secs: 9.5, fov: [52, 50], eye: [hut(-12, 2.7, -6.4), hut(-9, 2.95, -5.5), hut(-6.7, 3.1, -4.2), hut(-5.0, 3.05, -2.85), hut(-4.55, 2.75, -1.1), hut(-4.62, 2.38, 0.7), hut(-4.6, 2.72, 2.05)], at: [hut(-3.4, 2.85, -1.6), hut(-3.4, 2.8, -1.6), hut(-3.4, 2.75, -1.6), hut(-3.35, 2.6, -1.15), hut(-3.5, 2.2, 1.6), hut(-3.5, 2.05, 2.6), hut(-3.46, 2.1, 2.76)], sharp: [hut(-3.4, 2.75, -1.5), hut(-3.4, 2.75, -1.5), hut(-3.4, 2.75, -1.5), hut(-3.4, 2.6, -1.2), hut(-3.45, 2.1, 1.9), hut(-3.55, 2.08, 2.75)] } },
  { name: '6-down-the-jetty', hour: [18.05, 18.07], fstop: 4,
    wide: { secs: 11, fov: [50, 50], eye: [jetty(-1.6, 1.7, -0.1), jetty(3.2, 1.62, -0.12), jetty(7.8, 1.62, -0.15), jetty(12, 1.62, -0.1), jetty(16.6, 1.55, 0)], at: [jetty(10, 0.9, 0.6), jetty(14, 0.9, 0.9), jetty(20, 1.0, 0.4), jetty(27, 1.2, -1), jetty(40, 1.6, -4)] },
    tall: { secs: 7, fov: [62, 62], eye: [jetty(0.4, 1.7, -0.1), jetty(4, 1.62, -0.12), jetty(8, 1.62, -0.15), jetty(12, 1.62, -0.1), jetty(16.4, 1.55, 0)], at: [jetty(10, 0.6, 0.4), jetty(13, 0.6, 0.5), jetty(18, 0.7, 0.2), jetty(26, 1.0, -1), jetty(40, 1.6, -4)] } },
  { name: '7-over-the-cliffs', hour: [17.1, 17.15], fstop: 11,
    wide: { secs: 11, fov: [44, 46], eye: [[-66, 7, -84, true], [-64, 20, -78, true], [-58, 36, -64, true], [-47, 50, -44, true]], at: [[-10, 5, -34], [-5, 4, -20], [-1, 0, -7], [1, 0, -1]] },
    tall: { secs: 7.2, fov: [56, 58], eye: [[-66, 7, -84, true], [-64, 20, -78, true], [-58, 36, -64, true], [-47, 50, -44, true]], at: [[-10, 5, -34], [-5, 4, -20], [-1, 0, -7], [1, 0, -1]] } },
  { name: '8-sunset', hour: [18.86, 18.98], fstop: 5.6, ease: [0.2, 0.45],
    wide: { secs: 13, hold: 3, fov: [34, 40], eye: [[-6.5, 1.3, 1.2], [-2, 1.6, 3], [4, 1.9, 5.3], [9.5, 1.8, 7.4]], at: [[-60, 3.4, -19], [-60, 3.6, -19], [-60, 4, -18]] },
    tall: { secs: 10, hold: 3, fov: [48, 56], eye: [[-6.5, 1.3, 1.2], [-2, 1.6, 3], [4, 1.9, 5.3], [9, 1.8, 7.2]], at: [[-60, 5, -20], [-60, 5.5, -20], [-60, 6, -19]] } },
];
