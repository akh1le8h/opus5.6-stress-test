// The film: one walk, no cuts, in a long and a short version. Times in seconds; see walker.ts for what each list means.
import * as THREE from 'three/webgpu';
import type { Cove } from '../world/cove';
import { fromHut, fromJetty } from '../world/floor';
import { HUT } from '../world/layout';
import type { Foot, Glance, Take, Walker } from './walker';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const hut = (x: number, up: number, z: number) => { const [a, b] = fromHut(x, z); return V(a, HUT.floor + up, b); };
const jet = (a: number, y: number, b: number) => { const [x, z] = fromJetty(a, b); return V(x, y, z); };

/** Crab and gull with a part in the film, and where they wait for it. */
const CRAB = 2, CRAB_AT: [number, number] = [-2.75, 1.5], GULL = 1;

export function takes(cove: Cove, walker: () => Walker, clock: () => number): Record<'long' | 'reel', Take> {
  const at = (kind: string, i: number, up: number) => () => { const m = cove.life.find(kind, i); const p = m ? new THREE.Vector3().setFromMatrixPosition(m) : V(0, 0, 0); p.y += up; return p; };
  const fixed = (p: THREE.Vector3) => () => p, near = (x: number, up: number, z: number) => () => V(x, Math.max(0, cove.ground.at(x, z)) + up, z);
  const ahead = (secs: number, up: number) => () => walker().ahead(clock(), secs, up);
  const crab = () => { const p = cove.life.crabs.at(CRAB); p.y += 0.022; return p; }, gull = () => { const p = cove.life.gulls.at(GULL); p.y += cove.life.gulls.standing(GULL) ? 0.33 : 0.05; return p; };
  const face = (who: 'him' | 'her') => () => cove.couple[who].human.joint('head').clone().add(V(0, 0.07, 0));
  const hands = fixed(hut(-3.5, 0.49, -1.575)), cat = fixed(hut(-3.5, 0.41, 2.72)), flame = fixed(hut(-1.95, 1.04, -2.08));
  /** Between the flame and her face as she bends over it. */
  const glow = fixed(hut(-1.86, 1.17, -2.18));
  const h = (t: number, x: number, z: number, eye: number): Foot => { const [a, b] = fromHut(x, z); return { t, x: a, z: b, eye }; }, j = (t: number, a: number, b: number, eye: number): Foot => { const [x, z] = fromJetty(a, b); return { t, x, z, eye }; };
  const w = (t: number, x: number, z: number, eye: number): Foot => ({ t, x, z, eye }), L = (t: number, a: () => THREE.Vector3, hz?: number): Glance => ({ t, at: a, hz });
  // Round the trunk to its north side, where the low sun rakes across the bark.
  const trunk = fixed(V(3.4, 3.5, 16.4)), bark = fixed(V(3.08, 3.15, 16.1)), higher = fixed(V(2.96, 3.36, 16.1));
  // One ox-eye daisy among many, seen from the side away from the sun.
  const bloom = fixed(V(7.93, 2.09, 12.15));
  const stage = { t: -1, run: () => { cove.life.crabs.wait(CRAB, CRAB_AT[0], CRAB_AT[1], 4.4); cove.life.gulls.wait(GULL, 0.75); } };
  const opening = fixed(V(-6.5, 1.5, -4));

  return {
    long: {
      name: 'long', secs: 161.2, slider: [123, 130.5],
      hours: [[0, 18.35], [60, 18.66], [122, 18.97], [123.6, 18.985], [129.8, 19.7], [131, 19.715], [141.5, 19.8], [168, 19.84]],
      cues: [stage, { t: 53, run: () => cove.life.crabs.free(CRAB) }, { t: 66, run: () => cove.life.gulls.free(GULL) }],
      feet: [
        w(0, 10.2, 20.4, 1.7), w(3.6, 10.2, 20.4, 1.7), w(9.4, 5.2, 16.5, 1.6), w(12, 3.9, 15.2, 1.55), w(15, 3.4, 15.12, 1.52), w(18, 5.8, 14.1, 1.55), w(22, 9.05, 12.75, 0.52), w(24, 8.8, 12.52, 0.36), w(28.6, 8.52, 12.46, 0.33), w(30, 8.2, 11.7, 0.9),
        w(34, 3.2, 9.3, 1.6), w(38.4, -1.9, 4.2, 1.5), w(41, -3.2, 3.3, 0.3), w(44.8, -3.35, 2.95, 0.2), w(48, -2.72, 1.98, 0.14), w(52.8, -2.66, 1.86, 0.12), w(55.8, -3.15, -0.3, 0.3), w(58.6, -3.2, -2.3, 0.75), w(61.5, -3.42, -3.2, 0.42), w(66.2, -3.4, -3.42, 0.36),
        w(69, -2.7, -4.2, 1.5), h(77, -6.35, 0.76, 1.62), h(80, -4.3, 0.72, 1.6), h(83, -4.42, -1.42, 1.12), h(86.6, -4.36, -1.52, 1.05), h(89.4, -4.66, -0.6, 1.25), h(93.5, -4.35, 1.75, 1.05), h(98, -4.28, 2.05, 0.78), h(101, -4.35, 0.76, 1.6),
        h(103.5, -6.6, 0.76, 1.62), j(107, -0.6, 0, 1.62), j(115.5, 12.6, -0.12, 1.5), j(118, 13.35, 0.12, 0.62), j(120.4, 13.45, 0.1, 0.6), j(122.6, 14.15, -0.05, 1.62), j(133.2, 14.15, -0.05, 1.62),
        j(143.5, -0.6, 0, 1.62), h(147.4, -6.5, 0.76, 1.62), h(150.6, -4.1, 0.74, 1.6), h(153.6, -2.45, 0.45, 1.6), h(157, -2.55, -0.7, 1.45), h(158.6, -2.55, -1.0, 1.16), h(164, -2.5, -1.3, 1.1),
      ],
      looks: [
        L(0, opening), L(2.4, at('flying', 0, 0), 0.22), L(4.2, ahead(4, 1.2), 0.3), L(6.6, trunk), L(9.8, bark, 0.42), L(12.8, higher, 0.2), L(15.4, ahead(2.5, 0.6), 0.27),
        L(19, bloom), L(29, ahead(5, 0.4), 0.35), L(33, near(-9, 1.4, 3), 0.3), L(36.5, near(-5, 0.03, 2.4)), L(43, near(-4.6, 0.0, 1.9), 0.3), L(45.8, crab, 0.55),
        L(56.3, gull, 0.4), L(67.2, gull, 0.7), L(69.2, fixed(hut(-4, 1.6, 0)), 0.3), L(75, face('him'), 0.35), L(78.5, face('her'), 0.4), L(81.6, hands), L(86.6, face('him'), 0.28), L(88.6, face('her'), 0.35), L(90.4, cat, 0.42),
        L(98.6, ahead(3, 0.9)), L(104, fixed(jet(30, 2.0, -6)), 0.3), L(110, fixed(jet(9.5, 0.7, 2.6)), 0.4), L(113.6, fixed(jet(14.5, 1.1, 0.75)), 0.42), L(120.6, fixed(V(-60, 7, -33)), 0.32),
        L(131.6, fixed(hut(-4, 1.2, 0)), 0.34), L(144.5, face('her'), 0.34), L(153.4, face('her'), 0.4), L(156.5, flame, 0.4), L(157.6, glow, 0.35),
      ],
      lens: [{ t: 0, wide: 52, tall: 66, stop: 5.6 }, { t: 7, wide: 52, tall: 66, stop: 4 }, { t: 12, wide: 44, tall: 54, stop: 2.8 }, { t: 15, wide: 42, tall: 52, stop: 2.8 }, { t: 18, wide: 50, tall: 64, stop: 2.8 }, { t: 23, wide: 40, tall: 52, stop: 2 }, { t: 28, wide: 40, tall: 52, stop: 2 }, { t: 33, wide: 52, tall: 66, stop: 4 }, { t: 41, wide: 42, tall: 54, stop: 2.8 }, { t: 48, wide: 34, tall: 44, stop: 2.8 }, { t: 52.6, wide: 34, tall: 44, stop: 2.8 }, { t: 55, wide: 40, tall: 52, stop: 2.8 }, { t: 61, wide: 34, tall: 44, stop: 2.8 }, { t: 65.8, wide: 30, tall: 38, stop: 2.8 }, { t: 69, wide: 50, tall: 64, stop: 4 }, { t: 80, wide: 50, tall: 62, stop: 2.8 }, { t: 84, wide: 36, tall: 46, stop: 2.8 }, { t: 90, wide: 42, tall: 52, stop: 2.8 }, { t: 97, wide: 34, tall: 44, stop: 2.8 }, { t: 103, wide: 52, tall: 66, stop: 4 }, { t: 115, wide: 50, tall: 62, stop: 2.8 }, { t: 119, wide: 38, tall: 48, stop: 2 }, { t: 123, wide: 50, tall: 62, stop: 4 }, { t: 134, wide: 50, tall: 62, stop: 2.8 }, { t: 154, wide: 48, tall: 60, stop: 2.8 }, { t: 158, wide: 40, tall: 52, stop: 2.8 }, { t: 163, wide: 36, tall: 48, stop: 2.8 }],
    },
    reel: {
      name: 'reel', secs: 65.5, slider: [42.7, 47.6],
      hours: [[0, 18.42], [5, 18.55], [41.2, 18.95], [42.8, 18.968], [46.2, 19.8], [47.4, 19.825], [65.6, 19.84]],
      cues: [stage, { t: 24.8, run: () => cove.life.crabs.free(CRAB) }, { t: 27.2, run: () => cove.life.gulls.free(GULL) }],
      feet: [
        w(0, 10.2, 20.4, 1.7), w(0.9, 10.2, 20.4, 1.7), w(4, 5.2, 16.5, 1.58), w(5.4, 3.9, 15.2, 1.54), w(6.9, 3.42, 15.13, 1.52), w(8.4, 5.8, 14.1, 1.5), w(10.7, 8.95, 12.62, 0.42), w(12.9, 8.55, 12.45, 0.33), w(13.5, 8.2, 11.8, 0.8),
        w(16, 3.2, 9.3, 1.5), w(20.2, -2.7, 3.6, 0.7), w(21, -3.1, 3.0, 0.24), w(22.9, -2.71, 1.98, 0.14), w(24.6, -2.66, 1.87, 0.12), w(27.1, -3.1, -0.3, 0.32), w(28.4, -2.7, -2.0, 1.1), h(32.4, -6.4, 0.76, 1.6), h(33.8, -4.3, 0.72, 1.55),
        h(35, -4.42, -1.5, 1.12), h(36.9, -4.38, -1.55, 1.05), h(39, -4.36, 1.65, 1.0), h(40.5, -4.32, 1.95, 0.9), h(42, -5.9, 0.8, 1.6), h(48.6, -5.95, 0.82, 1.6), h(50.6, -5.6, 0.8, 1.6),
        h(54.4, -2.5, 0.5, 1.58), h(57.4, -2.56, -0.7, 1.42), h(60.6, -2.55, -1.0, 1.16), h(66.6, -2.5, -1.3, 1.1),
      ],
      looks: [
        L(0, opening), L(1, ahead(2.5, 1.2), 0.4), L(2.2, trunk, 0.45), L(4.1, bark, 0.5), L(5.8, higher, 0.25), L(7.1, ahead(2, 0.6), 0.42), L(8.1, bloom, 0.55), L(12.9, ahead(2.5, 0.4), 0.5), L(14.6, near(-5, 0.3, 2.4), 0.5), L(18.4, near(-4.7, 0.02, 2.3), 0.5), L(21.6, crab, 0.7),
        L(27.8, fixed(hut(-4, 1.5, 0)), 0.32), L(31.2, face('him'), 0.5), L(33.6, hands, 0.55), L(36.5, cat, 0.62), L(40.5, fixed(V(-60, 7, -33)), 0.45), L(47.6, face('her'), 0.5), L(57, flame, 0.45), L(60, glow, 0.35),
      ],
      lens: [{ t: 0, wide: 52, tall: 66, stop: 5.6 }, { t: 3, wide: 52, tall: 66, stop: 4 }, { t: 5.2, wide: 46, tall: 56, stop: 2.8 }, { t: 6.8, wide: 44, tall: 54, stop: 2.8 }, { t: 8.4, wide: 50, tall: 64, stop: 2.8 }, { t: 10.5, wide: 42, tall: 54, stop: 2 }, { t: 12.6, wide: 42, tall: 54, stop: 2 }, { t: 15, wide: 52, tall: 66, stop: 4 }, { t: 20.4, wide: 44, tall: 56, stop: 2.8 }, { t: 22.6, wide: 34, tall: 44, stop: 2.8 }, { t: 24.6, wide: 34, tall: 44, stop: 2.8 }, { t: 26.6, wide: 48, tall: 62, stop: 4 }, { t: 33.1, wide: 50, tall: 62, stop: 2.8 }, { t: 35.4, wide: 34, tall: 44, stop: 2.8 }, { t: 38.6, wide: 42, tall: 52, stop: 2.8 }, { t: 40, wide: 36, tall: 46, stop: 2.8 }, { t: 42, wide: 50, tall: 64, stop: 4 }, { t: 49.6, wide: 50, tall: 62, stop: 2.8 }, { t: 56.6, wide: 46, tall: 58, stop: 2.8 }, { t: 61.1, wide: 40, tall: 52, stop: 2.8 }, { t: 64.1, wide: 36, tall: 48, stop: 2.8 }],
    },
  };
}
