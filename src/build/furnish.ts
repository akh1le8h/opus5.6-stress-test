// The household's things, inside and on the porch. Same frame as the hut.
import * as THREE from 'three/webgpu';
import { noise2, noise3 } from '../world/math';
import { D, roofY, W } from './hut';
import { K, Kit, type Look, type P3 } from './kit';

const oiled = (c: P3 = [0.9, 0.82, 0.74], grime = 0.3): Look => ({ kind: K.oiled, col: c, grime });
const raw = (g = 0.4): Look => ({ kind: K.wood, grime: g });
const cloth = (c: P3): Look => ({ kind: K.cloth, col: c });
const iron: Look = { kind: K.iron, col: [1, 1, 1] };
const rope: Look = { kind: K.rope, col: [0.5, 0.4, 0.26] };
const wicker: Look = { kind: K.wicker, col: [0.46, 0.33, 0.18] };

// ------------------------------------------------------------------ small objects, standing on y = 0
export const pot = (k: Kit, R: number, look: Look, lid = true) => {
  k.lathe([[0, 0], [R * 0.72, 0], [R * 0.95, R * 0.3], [R, R * 0.7], [R * 0.9, R * 1.08], [R * 0.8, R * 1.2], [R * 0.86, R * 1.28], [R * 0.8, R * 1.28], [R * 0.74, R * 1.16], [R * 0.86, R * 0.8], [R * 0.7, R * 0.2], [0, R * 0.12]], look);
  if (lid) { k.at([0, R * 1.26, 0], 0, () => k.lathe([[R * 0.82, 0], [R * 0.8, R * 0.05], [R * 0.4, R * 0.17], [R * 0.09, R * 0.21], [R * 0.08, R * 0.29], [R * 0.15, R * 0.35], [R * 0.1, R * 0.41], [0, R * 0.42]], look)); }
  for (const s of [-1, 1]) k.tube([[s * R * 0.9, R * 0.98, -R * 0.2], [s * R * 1.16, R * 1.02, -R * 0.14], [s * R * 1.2, R * 1.03, 0], [s * R * 1.16, R * 1.02, R * 0.14], [s * R * 0.9, R * 0.98, R * 0.2]], R * 0.06, look, 7);
};
export const bowl = (k: Kit, R: number, look: Look) => k.lathe([[0, 0], [R * 0.45, 0], [R * 0.5, R * 0.08], [R * 0.85, R * 0.32], [R, R * 0.62], [R * 0.95, R * 0.63], [R * 0.78, R * 0.34], [R * 0.4, R * 0.14], [0, R * 0.12]], look, { seg: 26 });
export const plate = (k: Kit, R: number, look: Look) => k.lathe([[0, 0], [R * 0.6, 0], [R * 0.72, R * 0.05], [R, R * 0.13], [R * 0.98, R * 0.16], [R * 0.7, R * 0.09], [0, R * 0.05]], look, { seg: 30 });
export const cup = (k: Kit, look: Look) => { k.lathe([[0, 0], [0.026, 0], [0.034, 0.012], [0.038, 0.045], [0.037, 0.082], [0.033, 0.082], [0.033, 0.04], [0.02, 0.01], [0, 0.008]], look, { seg: 18 }); k.tube([[0.036, 0.066, 0], [0.056, 0.064, 0], [0.062, 0.044, 0], [0.052, 0.026, 0], [0.036, 0.022, 0]], 0.0045, look, 7); };
export const bottle = (k: Kit, h: number, col: P3) => k.lathe([[0, 0], [h * 0.15, 0], [h * 0.155, h * 0.05], [h * 0.155, h * 0.55], [h * 0.12, h * 0.68], [h * 0.05, h * 0.78], [h * 0.045, h * 0.94], [h * 0.055, h * 0.95], [h * 0.055, h], [0, h]], { kind: K.glass, col }, { seg: 18, wobble: 0.002 });
export const jar = (k: Kit, R: number, h: number, look: Look) => { k.lathe([[0, 0], [R * 0.8, 0], [R, h * 0.15], [R, h * 0.7], [R * 0.75, h * 0.86], [R * 0.72, h], [0, h]], look, { seg: 20 }); k.at([0, h, 0], 0, () => k.lathe([[R * 0.78, -0.004], [R * 0.8, 0.012], [R * 0.3, 0.022], [0, 0.022]], { kind: K.plain, col: [0.42, 0.3, 0.17] }, { seg: 16 })); };

export function basket(k: Kit, R: number, h: number, flare = 1.12, handle = false) {
  k.lathe([[0, 0], [R * 0.9, 0], [R, 0.02], [R * flare, h], [R * flare * 1.03, h + 0.014], [R * flare * 0.96, h + 0.016], [R * flare * 0.93, h - 0.01], [R * 0.93, 0.03], [0, 0.025]], wicker, { seg: 30, wobble: 0.012 });
  k.tube(Array.from({ length: 33 }, (_, i): P3 => { const a = (i / 32) * 6.2832; return [Math.cos(a) * R * flare, h + 0.008 + 0.004 * Math.sin(a * 24), Math.sin(a) * R * flare]; }), 0.012, { kind: K.rope, col: [0.5, 0.36, 0.2] }, 7);
  if (handle) k.tube(Array.from({ length: 13 }, (_, i): P3 => { const a = (i / 12) * Math.PI; return [Math.cos(a) * R * flare, h + Math.sin(a) * R * 1.15, 0]; }), 0.011, { kind: K.rope, col: [0.5, 0.36, 0.2] }, 7);
}

export function coil(k: Kit, R: number, turns: number, r = 0.013, look = rope) {
  const n = turns * 26, p: P3[] = [];
  for (let i = 0; i <= n; i++) { const t = i / 26, a = t * 6.2832, layer = Math.floor(t / 3), q = R - (t % 3) * r * 1.9 + 0.006 * Math.sin(a * 1.7 + t); p.push([Math.cos(a) * q, r + layer * r * 1.75 + 0.004 * Math.sin(a * 2.3), Math.sin(a) * q]); }
  p.push([p[n][0] * 1.2, r, p[n][2] * 1.2 + 0.06], [p[n][0] * 1.45, r, p[n][2] * 1.1 + 0.16]);
  k.tube(p, r, look, 7, 0.06);
}

export function stool(k: Kit, h = 0.44) {
  k.at([0, h, 0], k.r.range(0, 6), () => k.lathe([[0, -0.035], [0.15, -0.035], [0.16, -0.025], [0.162, -0.008], [0.152, 0], [0, 0.001]], oiled([0.95, 0.85, 0.72], 0.5), { seg: 28 }));
  for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.4; k.tube([[Math.cos(a) * 0.09, h - 0.03, Math.sin(a) * 0.09], [Math.cos(a) * 0.175, 0, Math.sin(a) * 0.175]], (t) => 0.017 - 0.003 * t, oiled(), 9); }
  for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.4, b = a + 2.094, q = 0.142, y = 0.17 + i * 0.012; k.tube([[Math.cos(a) * q, y, Math.sin(a) * q], [Math.cos(b) * q, y, Math.sin(b) * q]], 0.0085, oiled(), 7); }
}

function chair(k: Kit) {
  const leg = oiled([0.86, 0.74, 0.62], 0.4);
  for (const x of [-0.19, 0.19]) { k.tube([[x, 0, 0.19], [x, 0.44, 0.18]], 0.018, leg, 9); k.tube([[x, 0, -0.2], [x, 0.44, -0.18], [x * 0.98, 0.9, -0.25]], 0.018, leg, 9); for (const y of [0.16, 0.3]) k.tube([[x, y, 0.185], [x, y, -0.19]], 0.01, leg, 7); }
  for (const y of [0.12, 0.26]) k.tube([[-0.19, y, 0.187], [0.19, y, 0.187]], 0.01, leg, 7);
  for (const y of [0.6, 0.72, 0.84]) k.sheet(8, 2, (u, v): P3 => [(u - 0.5) * 0.37, y + (v - 0.5) * 0.055, -0.205 - (y - 0.44) * 0.13 - 0.02 * Math.cos((u - 0.5) * 2.6)], leg, [0.37, 0.055], 0.011);
  k.sheet(10, 10, (u, v): P3 => [(u - 0.5) * 0.4, 0.452 - 0.014 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI), (v - 0.5) * 0.39], { kind: K.wicker, col: [0.56, 0.44, 0.26] }, [0.4, 0.39], 0.02);
}

/** A hung net: loose curtain gathered along its top edge. Drawn by the net pass, so only the shape is returned. */
export interface NetShape { nu: number; nv: number; at: (u: number, v: number) => P3; size: [number, number] }

export function furnish(k: Kit): NetShape[] {
  const r = k.r, nets: NetShape[] = [];

  // ================================================================== table under the west window
  k.at([-2.18, 0, -2.1], 0, () => {
    const top = oiled([1.0, 0.86, 0.7], 0.35);
    for (let i = 0; i < 5; i++) k.board([-0.36 + i * 0.165, 0.735, -0.66], [-0.36 + i * 0.165, 0.735, 0.66], [0, 1, 0], 0.161, 0.032, top, { bevel: 0.004 });
    for (const z of [-0.56, 0.56]) { for (const x of [-0.33, 0.27]) k.board([x, 0, z], [x, 0.72, z], [1, 0, 0], 0.07, 0.07, oiled(), { bevel: 0.007, taper: 1.08 }); k.board([-0.33, 0.66, z], [0.27, 0.66, z], [0, 0, 1], 0.09, 0.022, oiled()); }
    for (const x of [-0.33, 0.27]) k.board([x, 0.66, -0.56], [x, 0.66, 0.56], [1, 0, 0], 0.09, 0.022, oiled());
    k.at([0, 0.752, 0], 0, () => {
      k.at([0.23, 0, 0.02], 0, () => oilLamp(k));
      k.at([-0.1, 0, 0.36], 0.4, () => { plate(k, 0.125, { kind: K.glaze, col: [0.66, 0.62, 0.52] }); k.at([0.0, 0.022, 0.0], 0.5, () => bread(k)); });
      k.at([0.16, 0, 0.4], 2.2, () => cup(k, { kind: K.glaze, col: [0.24, 0.33, 0.4] }));
      k.at([-0.05, 0, -0.36], 0.9, () => cup(k, { kind: K.glaze, col: [0.62, 0.56, 0.44] }));
      k.at([-0.24, 0, -0.1], 0, () => { bowl(k, 0.13, { kind: K.glaze, col: [0.3, 0.38, 0.36] }); for (const [x, z, s, y] of [[0.03, 0.02, 0.036, 0.05], [-0.042, 0.015, 0.034, 0.048], [0.0, -0.045, 0.035, 0.05], [0.0, -0.004, 0.034, 0.095]]) k.at([x, y, z], r.range(0, 6), () => lemon(k, s)); });
      k.at([-0.2, 0, -0.45], 0, () => bottle(k, 0.27, [0.22, 0.42, 0.2]));
      k.board([0.05, 0.006, -0.52], [0.23, 0.006, -0.44], [0, 1, 0], 0.13, 0.012, { kind: K.plain, col: [0.24, 0.12, 0.08] });
      k.board([0.055, 0.02, -0.517], [0.225, 0.02, -0.441], [0, 1, 0], 0.12, 0.016, { kind: K.plain, col: [0.68, 0.62, 0.5] });
      k.board([0.05, 0.034, -0.52], [0.23, 0.034, -0.44], [0, 1, 0], 0.13, 0.008, { kind: K.plain, col: [0.24, 0.12, 0.08] });
    });
  });
  k.at([-1.32, 0, -1.8], -1.35, () => chair(k));
  k.at([-2.0, 0, -0.98], 2.9, () => chair(k));

  // ================================================================== kitchen corner, north-east
  stove(k);
  // Work shelf along the north wall, under the small window.
  k.at([0.35, 0, -3.66], 0, () => {
    for (const z of [-0.12, 0.07]) k.board([-0.75, 0.84, z], [0.75, 0.84, z], [0, 1, 0], 0.186, 0.034, oiled([0.98, 0.86, 0.72], 0.55));
    for (const x of [-0.7, 0.7]) { for (const z of [-0.18, 0.13]) k.board([x, 0, z], [x, 0.82, z], [1, 0, 0], 0.055, 0.055, oiled()); }
    for (const z of [-0.12, 0.07]) k.board([-0.72, 0.28, z], [0.72, 0.28, z], [0, 1, 0], 0.18, 0.024, oiled());
    k.at([-0.48, 0.86, -0.02], 0.3, () => { k.board([-0.17, 0.011, 0], [0.17, 0.011, 0], [0, 1, 0], 0.22, 0.022, oiled([1.15, 1.0, 0.82], 0.2)); k.at([0.05, 0.026, 0.0], 0.8, () => fish(k, 0.23)); knife(k, [-0.12, 0.028, 0.07], 0.35); });
    k.at([0.12, 0.857, -0.06], 0, () => bowl(k, 0.1, { kind: K.terracotta, col: [1, 1, 1] }));
    k.at([0.36, 0.857, -0.07], 0, () => jar(k, 0.055, 0.15, { kind: K.glaze, col: [0.55, 0.5, 0.4] }));
    k.at([0.5, 0.857, 0.0], 0, () => jar(k, 0.045, 0.11, { kind: K.terracotta, col: [1, 1, 1] }));
    k.at([0.62, 0.857, -0.1], 0, () => bottle(k, 0.24, [0.4, 0.28, 0.12]));
    k.at([-0.4, 0.293, 0], 0, () => pot(k, 0.13, iron));
    k.at([0.05, 0.293, 0], 0, () => basket(k, 0.13, 0.13));
    for (let i = 0; i < 9; i++) k.at([0.05 + r.range(-0.07, 0.07), 0.36 + r.range(0, 0.05), r.range(-0.07, 0.07)], r.range(0, 6), () => lemon(k, r.range(0.026, 0.036), [0.42, 0.29, 0.16]));
    k.at([0.45, 0.293, 0], 0, () => bucket(k, 0.13, 0.22, false));
  });
  // Things on hooks and strings.
  k.tube([[-0.5, 2.05, -3.94], [1.0, 2.05, -3.94]], 0.009, iron, 7);
  for (const [x, f] of [[-0.38, () => ladle(k)], [-0.2, () => ladle(k, true)], [0.86, () => pan(k)]] as const) k.at([x, 2.04, -3.915], 0, f);
  for (let i = 0; i < 3; i++) garland(k, [1.35 + i * 0.13, EAVES - 0.02, -1.98], i);
  // Crockery shelf on the east wall by the stove.
  shelf(k, [2.9, 1.55, -1.75], 1.05, () => {
    for (let i = 0; i < 5; i++) k.at([0.02, 0.0 + i * 0.011, -0.36], r.range(0, 6), () => plate(k, 0.105, { kind: K.glaze, col: i % 2 ? [0.62, 0.58, 0.48] : [0.42, 0.48, 0.47] }));
    for (let i = 0; i < 3; i++) k.at([0.0, i * 0.03, -0.1], r.range(0, 6), () => bowl(k, 0.075, { kind: K.glaze, col: [0.32 + i * 0.1, 0.4, 0.38] }));
    for (const z of [0.09, 0.19, 0.3]) k.at([0.02, 0, z], r.range(0, 6), () => cup(k, { kind: K.glaze, col: z > 0.25 ? [0.5, 0.26, 0.18] : [0.6, 0.55, 0.45] }));
    k.at([0.0, 0, 0.43], 0, () => jar(k, 0.05, 0.13, { kind: K.glaze, col: [0.3, 0.36, 0.42] }));
  });

  // ================================================================== bed, south-east
  bed(k);
  // Blanket chest at its foot.
  k.at([2.12, 0, 1.42], 0, () => chest(k));
  // Books, a clock and a jar of shells over the bed.
  shelf(k, [2.9, 1.5, 1.75], 0.8, () => {
    let z = -0.36;
    for (let i = 0; i < 9; i++) { const w = r.range(0.018, 0.038), h = r.range(0.15, 0.21); k.board([-0.02, 0, z + w / 2], [-0.02 + (i === 8 ? 0.03 : 0), h, z + w / 2 + (i === 8 ? 0.05 : 0)], [0, 0, 1], 0.13, w - 0.002, { kind: K.plain, col: r.pick<P3>([[0.25, 0.1, 0.07], [0.12, 0.17, 0.2], [0.3, 0.22, 0.12], [0.14, 0.18, 0.1], [0.36, 0.3, 0.2]]) }); z += w; }
    k.at([0, 0, 0.12], 0, () => jar(k, 0.055, 0.12, { kind: K.glass, col: [1.6, 1.8, 1.8] }));
    k.at([0, 0, 0.28], 0, () => { k.board([-0.03, 0.09, -0.07], [-0.03, 0.09, 0.07], [1, 0, 0], 0.18, 0.07, oiled([0.8, 0.6, 0.45])); k.at([-0.068, 0.1, 0], new THREE.Euler(0, 0, 1.5708), () => k.lathe([[0, 0], [0.052, 0], [0.056, 0.004], [0.05, 0.007], [0, 0.007]], { kind: K.plain, col: [0.72, 0.68, 0.58] }, { seg: 24 })); });
  });

  // ================================================================== fishing gear, south-west corner
  k.at([-2.72, 0, 3.5], 0, () => {
    for (let i = 0; i < 2; i++) oar(k, [0.05 + i * 0.12, 0, 0.32 - i * 0.05], [-0.1 + i * 0.05, 2.3, 0.4]);
    k.tube([[0.38, 0, 0.36], [0.2, 2.2, 0.44]], 0.017, raw(0.5), 9, 0.08); // boat hook
    k.at([0.2, 2.2, 0.44], 0, () => k.tube([[0, -0.08, 0], [0, 0.07, 0], [0.03, 0.12, 0], [0.07, 0.1, 0], [0.08, 0.06, 0]], 0.007, iron, 7));
    k.at([0.55, 0, 0.12], 0.4, () => trap(k));
    k.at([0.52, 0.31, 0.12], 1.3, () => coil(k, 0.17, 6));
    k.at([1.1, 0, 0.2], 0, () => bucket(k, 0.15, 0.27, true));
  });
  for (let i = 0; i < 6; i++) k.at([-2.86, 1.72 + 0.16 * Math.sin(i * 1.9), 2.3 + i * 0.14], 0, () => float_(k, i));
  nets.push({ nu: 26, nv: 22, size: [1.9, 1.5], at: (u, v) => {
    const g = Math.sin(u * 19) * 0.035 + Math.sin(u * 7 + 1) * 0.05, z = 2.15 + u * 1.5, sag = Math.abs(Math.sin(u * Math.PI * 3)) * 0.13;
    return [-2.9 + 0.05 + (0.05 + g * 0.6) * (0.4 + v), 2.1 - sag * (1 - v) - v * (1.15 + 0.12 * Math.sin(u * 5)), z + g * v * 0.6];
  } });
  // Pegs by the door: oilskin, straw hat, scarf.
  k.board([-2.945, 1.72, -0.72], [-2.945, 1.72, 0.12], [1, 0, 0], 0.08, 0.02, oiled());
  for (const z of [-0.62, -0.32, -0.02]) k.tube([[-2.94, 1.72, z], [-2.86, 1.745, z]], 0.009, oiled(), 7);
  coat(k, [-2.88, 1.72, -0.6]);
  k.at([-2.86, 1.62, -0.02], new THREE.Euler(0.05, 0.1, -1.35), () => hat(k));

  // ================================================================== middle of the room
  // Rag rug, a little rucked.
  k.sheet(34, 26, (u, v): P3 => { const x = (u - 0.5) * 1.7, z = (v - 0.5) * 1.15; return [x + 0.15, 0.008 + 0.012 * Math.max(0, noise2(x * 2.2, z * 1.4, 77)) + 0.004 * Math.sin(v * 70), z + 0.55 + 0.02 * noise2(x * 3, 1, 78)]; }, { kind: K.cloth, col: [0.42, 0.22, 0.16] }, [1.7, 1.15], 0.012);
  for (let i = 0; i < 9; i++) k.sheet(20, 1, (u, v): P3 => { const x = (u - 0.5) * 1.7, z = -0.5 + i * 0.125 + v * 0.05; return [x + 0.15, 0.0165 + 0.012 * Math.max(0, noise2(x * 2.2, z * 1.4, 77)), z + 0.55 + 0.02 * noise2(x * 3, 1, 78)]; }, cloth(r.pick<P3>([[0.52, 0.44, 0.3], [0.16, 0.22, 0.27], [0.5, 0.3, 0.14], [0.3, 0.14, 0.11]])), [1.7, 0.05], 0.004);
  // Storm lantern on a beam hook.
  k.tube([[0.0, EAVES - 0.07, 0.1], [0, EAVES - 0.2, 0.1]], 0.004, iron, 6);
  k.at([0, EAVES - 0.52, 0.1], 0.4, () => stormLantern(k));

  porchThings(k, nets);
  return nets;
}
const EAVES = 2.45;

export function oilLamp(k: Kit) {
  const brass: Look = { kind: K.brass, col: [1, 1, 1] };
  k.lathe([[0, 0], [0.062, 0], [0.066, 0.008], [0.04, 0.02], [0.02, 0.034], [0.018, 0.05], [0.05, 0.066], [0.064, 0.09], [0.062, 0.115], [0.04, 0.135], [0.024, 0.142], [0.026, 0.155], [0.033, 0.16], [0.033, 0.17], [0.012, 0.172], [0, 0.172]], brass, { seg: 28, wobble: 0.001 });
  k.at([0.03, 0.163, 0], new THREE.Euler(0, 0, -1.57), () => k.lathe([[0.003, 0], [0.003, 0.014], [0.009, 0.015], [0.009, 0.02], [0, 0.02]], brass, { seg: 10 }));
}

/** The glass chimney, drawn by the glass pass: (radius, height) profile above the lamp's base. */
export const CHIMNEY: [number, number][] = [[0.026, 0.172], [0.034, 0.19], [0.041, 0.215], [0.036, 0.245], [0.025, 0.275], [0.021, 0.32], [0.022, 0.355]];

/** Tin hurricane lantern; the flame sits 11 cm up. */
export function stormLantern(k: Kit) {
  const tin: Look = { kind: K.iron, col: [2.2, 2.1, 1.9] };
  k.lathe([[0, 0], [0.066, 0], [0.07, 0.01], [0.068, 0.05], [0.04, 0.062], [0.034, 0.075], [0, 0.075]], tin, { seg: 22 });
  k.at([0, 0.21, 0], 0, () => k.lathe([[0.042, 0], [0.046, 0.012], [0.05, 0.03], [0.03, 0.045], [0.034, 0.055], [0.012, 0.07], [0, 0.07]], tin, { seg: 20 }));
  for (const s of [-1, 1]) k.tube([[s * 0.064, 0.04, 0], [s * 0.076, 0.1, 0], [s * 0.074, 0.2, 0], [s * 0.045, 0.235, 0]], 0.0055, tin, 8);
  k.tube(Array.from({ length: 11 }, (_, i): P3 => { const a = (i / 10) * Math.PI; return [Math.cos(a) * 0.07, 0.17 + Math.sin(a) * 0.15, 0]; }), 0.0026, iron, 6);
}

function stove(k: Kit) {
  // Hand-built clay range: rounded block with a fire mouth, two holes, and a flue up through the roof.
  const clay = (g: number): Look => ({ kind: K.clay, col: [1, 1, 1], grime: g });
  k.at([2.05, 0, -3.2], 0, () => {
    const hx = 0.74, hz = 0.5, H = 0.72;
    const ring = (y: number, s: number, cut: number): P3[] => {
      const o: P3[] = [], n = 60;
      for (let i = 0; i < n; i++) {
        const a = (-i / n) * 6.2832, cx = Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.42), cz = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.42);
        let x = cx * hx * s, z = cz * hz * s;
        // Fire mouth: an arched recess in the south face.
        const m = Math.abs(x + 0.22);
        if (z > 0 && m < 0.2) z -= cut * Math.pow(Math.max(0, 1 - (m / 0.2) ** 4), 0.5);
        const w = 0.012 * noise3(x * 4, y * 4, z * 4, 5) + 0.02 * noise3(x * 1.5, y * 1.5, z * 1.5, 6);
        o.push([x * (1 + w), y, z * (1 + w)]);
      }
      return o;
    };
    const rows: [number, number, number][] = [[0, 1.05, 0], [0.05, 1.04, 0], [0.1, 1.0, 0], [0.13, 1.0, 0.34], [0.2, 0.995, 0.36], [0.3, 0.99, 0.36], [0.36, 0.985, 0.33], [0.4, 0.985, 0.24], [0.43, 0.985, 0.02], [0.5, 0.98, 0], [0.62, 0.98, 0], [H - 0.03, 0.99, 0], [H - 0.008, 0.975, 0], [H, 0.93, 0]];
    k.loft(rows.map(([y, s, c]) => ring(y, s, c)), clay(0.12), { uv: (i, j) => [(j / 60) * 4, rows[i][0]] });
    // Soot over the mouth and round the holes; embers and wood inside.
    k.sheet(10, 8, (u, v): P3 => [-0.22 + (u - 0.5) * 0.36, 0.44 + v * 0.2, 0.496 - v * 0.004 + 0.002 * Math.sin(u * 9)], clay(0.85), [0.36, 0.2], 0.003);
    for (const [x, R] of [[-0.3, 0.15], [0.16, 0.13]]) k.at([x, H - 0.006, 0.05], 0, () => k.lathe([[R + 0.05, -0.01], [R + 0.045, 0.012], [R + 0.015, 0.016], [R, 0.006], [R - 0.004, -0.02]], clay(0.8), { seg: 28, open: true }));
    k.at([-0.3, H + 0.005, 0.05], 0.3, () => pot(k, 0.165, { kind: K.iron, col: [0.9, 0.9, 0.9] }));
    k.at([0.16, H + 0.005, 0.05], 0, () => kettle(k));
    for (let i = 0; i < 5; i++) k.tube([[-0.3 + i * 0.035, 0.125 + (i % 2) * 0.035, 0.42], [-0.26 + i * 0.03, 0.14 + (i % 2) * 0.03, 0.12]], 0.019, { kind: K.wood, col: [0.5, 0.4, 0.33], grime: 0.9 }, 8, 0.2);
    // Flue.
    const top = roofY(0.42) + 0.95, f: P3[] = [];
    for (let i = 0; i <= 26; i++) { const t = i / 26; f.push([0.42 + 0.012 * Math.sin(t * 9), H - 0.05 + (RISE + top) * t, -0.26 + 0.01 * Math.cos(t * 7)]); }
    k.tube(f, (t) => (t < 0.08 ? 0.24 - t * 1.2 : 0.135 + 0.006 * Math.sin(t * 60)), clay(0.3), 26, 0.05);
    k.at([f[26][0], f[26][1] - 0.02, f[26][2]], 0, () => k.lathe([[0.13, 0], [0.175, 0.01], [0.18, 0.05], [0.15, 0.07], [0.115, 0.06], [0.1, -0.1]], clay(0.7), { seg: 24, open: true }));
    // Split logs beside it.
    for (let i = 0; i < 11; i++) { const row = i < 5 ? 0 : i < 9 ? 1 : 2, n = i < 5 ? i : i < 9 ? i - 4.5 : i - 7.9; k.tube([[-0.98 - row * 0.005, 0.055 + row * 0.088, -0.26 + n * 0.105], [-1.31 + k.r.range(-0.03, 0.03), 0.055 + row * 0.088, -0.26 + n * 0.105 + k.r.range(-0.02, 0.02)]], k.r.range(0.04, 0.052), { kind: K.wood, col: [0.75, 0.58, 0.44], grime: 0.6 }, 8, 0.28); }
  });
}
const RISE = -0.62;
/** Mouth of the flue, for the smoke. */
export const FLUE: P3 = [2.47, -0.05 + 0.72 + RISE + roofY(0.42) + 0.95 + 0.06, -3.46];

const kettle = (k: Kit) => {
  const e: Look = { kind: K.glaze, col: [0.13, 0.19, 0.24] };
  k.lathe([[0, 0], [0.105, 0], [0.118, 0.02], [0.112, 0.08], [0.07, 0.13], [0.05, 0.14], [0.05, 0.148], [0.02, 0.158], [0.012, 0.165], [0.016, 0.18], [0, 0.184]], e, { seg: 26 });
  k.tube([[0.095, 0.05, 0], [0.15, 0.085, 0], [0.172, 0.125, 0], [0.19, 0.138, 0]], (t) => 0.02 - 0.009 * t, e, 10);
  k.tube(Array.from({ length: 11 }, (_, i): P3 => { const a = (i / 10) * Math.PI; return [Math.cos(a) * 0.085, 0.11 + Math.sin(a) * 0.14, 0]; }), 0.006, iron, 8);
};
const lemon = (k: Kit, R: number, col: P3 = [0.66, 0.46, 0.06]) => k.lathe([[0, 0], [R * 0.45, R * 0.12], [R * 0.85, R * 0.55], [R * 0.95, R * 0.95], [R * 0.8, R * 1.4], [R * 0.4, R * 1.75], [R * 0.12, R * 1.9], [0, R * 1.95]], { kind: K.plain, col }, { seg: 14, wobble: 0.02 });
const bread = (k: Kit) => { k.loft(Array.from({ length: 13 }, (_, i): P3[] => { const t = i / 12, w = Math.pow(Math.sin(Math.PI * (0.04 + t * 0.92)), 0.55); return Array.from({ length: 16 }, (_, j): P3 => { const a = (j / 16) * 6.2832, y = Math.sin(a); return [Math.cos(a) * 0.052 * w * (1 + 0.05 * Math.sin(t * 40)), (y < 0 ? y * 0.45 : y) * 0.05 * w + 0.024, (t - 0.5) * 0.2]; }); }), { kind: K.plain, col: [0.42, 0.22, 0.085] }); };
const knife = (k: Kit, p: P3, yaw: number) => k.at(p, yaw, () => { k.board([0, 0.004, 0], [0.105, 0.004, 0], [0, 1, 0], 0.019, 0.014, oiled([0.7, 0.55, 0.42])); k.board([0.105, 0.004, 0], [0.27, 0.004, -0.004], [0, 1, 0], 0.022, 0.0022, { kind: K.iron, col: [5, 5, 5] }, { taper: 0.25, bevel: 0.0006 }); });

export function fish(k: Kit, L: number, col: P3 = [0.44, 0.47, 0.5]) {
  const prof: [number, number, number][] = [[0, 0.005, 0.006], [0.04, 0.04, 0.03], [0.14, 0.095, 0.06], [0.3, 0.125, 0.075], [0.5, 0.11, 0.062], [0.7, 0.07, 0.036], [0.84, 0.036, 0.018], [0.9, 0.03, 0.012]];
  k.loft(prof.map(([t, h, w]) => Array.from({ length: 14 }, (_, j): P3 => { const a = (j / 14) * 6.2832; return [t * L, w * L * 0.55 * (1 + Math.sin(a)) * 0.9, Math.cos(a) * h * L]; })), { kind: K.glaze, col });
  k.sheet(4, 4, (u, v): P3 => [L * (0.88 + 0.14 * u), 0.008, (v - 0.5) * L * (0.05 + 0.24 * u) * (1 + 0.12 * Math.abs(v - 0.5))], { kind: K.glaze, col: [col[0] * 0.7, col[1] * 0.7, col[2] * 0.7] }, [0.05, 0.05], 0.003);
}

const ladle = (k: Kit, slotted = false) => { k.tube([[0, 0, 0.012], [0, -0.03, 0.0], [0, -0.3, 0.004]], 0.0045, iron, 7); k.at([0, -0.34, 0.012], new THREE.Euler(slotted ? 1.5 : 0.3, 0, 0), () => k.lathe(slotted ? [[0, 0], [0.045, 0.002], [0.047, 0.006], [0, 0.004]] : [[0, 0], [0.022, 0.006], [0.036, 0.026], [0.038, 0.034], [0.034, 0.032], [0, 0.006]], iron, { seg: 18 })); };
const pan = (k: Kit) => { k.board([0, 0.01, 0.0], [0, -0.17, 0.004], [0, 0, 1], 0.022, 0.006, iron); k.at([0, -0.29, 0.0], new THREE.Euler(1.5708, 0, 0), () => k.lathe([[0, 0], [0.115, 0], [0.13, 0.036], [0.126, 0.037], [0.11, 0.005], [0, 0.004]], iron, { seg: 28 })); };

function garland(k: Kit, p: P3, kind: number) {
  const L = 0.62, r = k.r;
  k.tube([[p[0], p[1], p[2]], [p[0] + 0.01, p[1] - L, p[2]]], 0.005, rope, 6);
  for (let i = 0; i < (kind === 2 ? 26 : 17); i++) {
    const t = 0.18 + (i / (kind === 2 ? 26 : 17)) * 0.82, a = i * 2.4, y = p[1] - L * t;
    if (kind === 2) k.sheet(2, 4, (u, v): P3 => [p[0] + Math.cos(a) * (0.012 + 0.07 * v) + (u - 0.5) * 0.024 * Math.sin(v * 3), y - 0.05 * v * v * 2, p[2] + Math.sin(a) * (0.012 + 0.07 * v)], { kind: K.plain, col: [0.13, 0.16, 0.065] }, [0.02, 0.07], 0.001);
    else k.at([p[0] + Math.cos(a) * 0.032, y, p[2] + Math.sin(a) * 0.032], new THREE.Euler(Math.sin(a) * 0.9, a, -Math.cos(a) * 0.9), () => lemon(k, kind ? r.range(0.018, 0.023) : r.range(0.026, 0.032), kind ? [0.62, 0.55, 0.46] : [0.4, 0.17, 0.07]));
  }
}

function shelf(k: Kit, p: P3, L: number, things: () => void) {
  k.board([p[0] - 0.02, p[1] - 0.012, p[2] - L / 2], [p[0] - 0.02, p[1] - 0.012, p[2] + L / 2], [0, 1, 0], 0.2, 0.024, oiled());
  for (const s of [-1, 1]) k.board([p[0] + 0.07, p[1] - 0.2, p[2] + s * L * 0.36], [p[0] - 0.09, p[1] - 0.026, p[2] + s * L * 0.36], [0, 0, 1], 0.03, 0.026, oiled());
  k.at([p[0] - 0.02, p[1] + 0.001, p[2]], 0, things);
}

export function bucket(k: Kit, R: number, h: number, handle: boolean) {
  const n = 13;
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832; k.board([Math.cos(a) * R * 0.86, 0, Math.sin(a) * R * 0.86], [Math.cos(a) * R, h, Math.sin(a) * R], [Math.cos(a), 0, Math.sin(a)], (6.2832 * R * 0.9) / n + 0.002, 0.015, raw(0.55)); }
  k.lathe([[0, 0.02], [R * 0.85, 0.02], [R * 0.85, 0.03], [0, 0.03]], raw(0.7), { seg: 20 });
  for (const y of [0.18, 0.78]) k.tube(Array.from({ length: 27 }, (_, i): P3 => { const a = (i / 26) * 6.2832, q = R * (0.86 + 0.14 * y) + 0.0095; return [Math.cos(a) * q, h * y, Math.sin(a) * q]; }), 0.0055, iron, 6);
  if (handle) k.tube(Array.from({ length: 13 }, (_, i): P3 => { const a = (i / 12) * Math.PI; return [Math.cos(a) * R * 1.02, h * 0.95 + Math.sin(a) * R * 0.95, Math.sin(a) * 0.05]; }), 0.007, rope, 7);
}

function bed(k: Kit) {
  const r = k.r, f = oiled([0.8, 0.68, 0.57], 0.3);
  k.at([2.2, 0, 2.86], 0, () => {
    for (const x of [-0.68, 0.68]) { k.board([x, 0, 1.0], [x, 1.02, 1.0], [1, 0, 0], 0.065, 0.065, f, { bevel: 0.008 }); k.board([x, 0, -1.0], [x, 0.62, -1.0], [1, 0, 0], 0.065, 0.065, f, { bevel: 0.008 }); k.board([x, 0.3, -1.0], [x, 0.3, 1.0], [1, 0, 0], 0.13, 0.03, f); }
    for (let i = 0; i < 7; i++) k.board([-0.57 + i * 0.19, 0.42, 1.0], [-0.57 + i * 0.19, 0.95, 1.0], [0, 0, 1], 0.11, 0.018, f);
    for (const y of [0.4, 0.98]) k.board([-0.68, y, 1.0], [0.68, y, 1.0], [0, 0, 1], 0.09, 0.032, f);
    for (const y of [0.3, 0.55]) k.board([-0.68, y, -1.0], [0.68, y, -1.0], [0, 0, 1], 0.09, 0.03, f);
    // Straw mattress, sheet and quilt, thrown on by hand.
    const puff = (x: number, z: number) => 0.012 * noise2(x * 3.1, z * 3.1, 12) + 0.007 * noise2(x * 8, z * 8, 13);
    k.loft([-0.97, -0.94, -0.5, 0, 0.5, 0.93, 0.96].map((z, i): P3[] => { const e = i === 0 || i === 6 ? 0.86 : 1; return Array.from({ length: 28 }, (_, j): P3 => { const a = (j / 28) * 6.2832, x = Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.25) * 0.65 * (0.9 + e * 0.1), y = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.35) * 0.085 * e; return [x, 0.43 + y + puff(x, z), z]; }); }), cloth([0.58, 0.52, 0.42]));
    const drape = (x0: number, z: number, lift: number): P3 => {
      const a = Math.abs(x0), side = Math.sign(x0), over = Math.max(0, a - 0.665);
      const x = side * (Math.min(a, 0.665) + Math.min(over, 0.02) + 0.012 * Math.sin(z * 11 + side) * Math.min(1, over * 6));
      return [x, 0.523 + lift + puff(x, z) - Math.max(0, over - 0.02) - 0.03 * Math.pow(a / 0.665, 6) * (over > 0 ? 1 : 0.5), z];
    };
    const patch: P3[] = [[0.5, 0.2, 0.14], [0.2, 0.28, 0.34], [0.56, 0.44, 0.24], [0.34, 0.38, 0.28], [0.58, 0.53, 0.44], [0.44, 0.27, 0.22]];
    // Patchwork: squares pieced together, puckered along the seams.
    for (let i = 0; i < 11; i++) for (let j = 0; j < 9; j++) k.sheet(6, 6, (u, v): P3 => {
      const x = -0.96 + ((i + u) / 11) * 1.92, z = -0.985 + ((j + v) / 9) * 1.42 + 0.02 * noise2(x * 2, 3, 14), p = Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
      const q = drape(x, z, 0.012 + 0.016 * Math.pow(p, 0.6) + 0.02 * Math.max(0, noise2(x * 2.4, z * 1.8, 15))); return q;
    }, cloth(patch[(i * 5 + j * 3 + (i * j) % 4) % 6].map((c) => c * r.range(0.85, 1.1)) as P3), [0.17, 0.16], 0.008);
    // Turned-down sheet.
    k.sheet(40, 6, (u, v): P3 => drape(-0.93 + u * 1.86, 0.4 + v * 0.2 + 0.012 * Math.sin(u * 14), 0.03 + 0.008 * Math.sin(v * 3.1)), cloth([0.72, 0.68, 0.6]), [1.86, 0.2], 0.01);
    for (const s of [-1, 1]) k.at([s * 0.32, 0.6, 0.76], new THREE.Euler(-0.25, s * 0.06, 0), () => k.loft(Array.from({ length: 15 }, (_, i): P3[] => { const t = i / 14, e = Math.pow(Math.sin(Math.PI * (0.03 + 0.94 * t)), 0.42); return Array.from({ length: 22 }, (_, j): P3 => { const a = (j / 22) * 6.2832; return [(t - 0.5) * 0.56, Math.sin(a) * 0.075 * e * (1 + 0.14 * noise2(t * 5, a, 20 + s)), Math.cos(a) * 0.185 * (0.85 + 0.15 * e)]; }); }), cloth([0.7, 0.66, 0.58])));
  });
}

function chest(k: Kit) {
  const f: Look = { kind: K.paint, col: [0.24, 0.3, 0.27], grime: 0.6 };
  for (const y of [0.09, 0.24]) { for (const z of [-0.2, 0.2]) k.board([-0.42, y, z], [0.42, y, z], [0, 0, 1], 0.146, 0.022, f); for (const x of [-0.42, 0.42]) k.board([x, y, -0.2], [x, y, 0.2], [1, 0, 0], 0.146, 0.022, f); }
  for (const z of [-0.105, 0.105]) k.board([-0.45, 0.335, z], [0.45, 0.335, z], [0, 1, 0], 0.226, 0.028, f, { bevel: 0.007 });
  for (const x of [-0.3, 0.3]) { k.board([x, 0.02, 0.215], [x, 0.33, 0.215], [0, 0, 1], 0.03, 0.004, iron); k.board([x, 0.352, -0.21], [x, 0.352, 0.22], [0, 1, 0], 0.03, 0.004, iron); }
  k.sheet(16, 12, (u, v): P3 => [(u - 0.4) * 0.5, 0.362 + 0.012 * noise2(u * 5, v * 5, 31) + 0.03 * Math.sin(v * 3.1) * 0.5, (v - 0.5) * 0.36], cloth([0.24, 0.27, 0.31]), [0.5, 0.36], 0.024);
}

export function oar(k: Kit, a: P3, b: P3) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), L = d.length(); d.normalize();
  const p = (t: number): P3 => { const q = A.clone().addScaledVector(d, t * L); return [q.x, q.y, q.z]; };
  k.tube([p(0.27), p(0.5), p(0.75), p(0.94), p(1)], (t) => (t > 0.92 ? 0.014 : 0.021), raw(0.35), 10, 0.03);
  k.board(p(0), p(0.3), [d.y, -d.x, 0.2], 0.135, 0.018, raw(0.35), { taper: 0.55, bevel: 0.006 });
}

/** Withy crab pot. */
export function trap(k: Kit) {
  const R = 0.21, H = 0.3, w: Look = { kind: K.rope, col: [0.4, 0.3, 0.18] };
  for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.2832; k.tube([[Math.cos(a) * R, 0, Math.sin(a) * R], [Math.cos(a) * R * 1.03, H * 0.5, Math.sin(a) * R * 1.03], [Math.cos(a) * R * 0.75, H * 0.9, Math.sin(a) * R * 0.75], [Math.cos(a) * 0.085, H, Math.sin(a) * 0.085], [Math.cos(a) * 0.075, H * 0.68, Math.sin(a) * 0.075]], 0.0055, w, 6); }
  for (const [y, q] of [[0.01, 1], [0.08, 1.02], [0.16, 1.03], [0.235, 0.88], [0.29, 0.52]]) k.tube(Array.from({ length: 25 }, (_, i): P3 => { const a = (i / 24) * 6.2832; return [Math.cos(a) * R * q, y, Math.sin(a) * R * q]; }), 0.007, w, 6);
}

export const float_ = (k: Kit, i: number) => { const c: P3[] = [[0.5, 0.18, 0.1], [0.62, 0.56, 0.42], [0.18, 0.3, 0.34]]; k.lathe([[0, -0.055], [0.03, -0.05], [0.045, -0.02], [0.045, 0.02], [0.03, 0.05], [0, 0.055]], { kind: K.paint, col: c[i % 3], grime: 0.8 }, { seg: 16 }); };

function coat(k: Kit, p: P3) {
  k.sheet(20, 16, (u, v): P3 => { const a = (u - 0.5) * 2, w = (0.07 + 0.2 * Math.pow(v, 0.65)), f = Math.sin(a * 9 + 1) * 0.018 * v; return [p[0] + 0.05 * Math.cos(a * 1.4) + f, p[1] + 0.02 - v * 0.98 - 0.03 * a * a * (1 - v), p[2] + a * w * 0.85]; }, cloth([0.4, 0.31, 0.13]), [0.6, 1], 0.012);
}
export const hat = (k: Kit) => k.lathe([[0.2, 0], [0.19, 0.006], [0.1, 0.012], [0.09, 0.02], [0.084, 0.08], [0.06, 0.1], [0, 0.104]], { kind: K.wicker, col: [0.6, 0.47, 0.26] }, { seg: 32, wobble: 0.02 });

function porchThings(k: Kit, nets: NetShape[]) {
  const X = -W - 0.1;
  // Bench where they sit in the evening, facing the sea.
  k.at([X - 0.3, 0, -1.55], 0, () => {
    for (let i = 0; i < 3; i++) k.board([-0.2 + i * 0.145, 0.43, -0.78], [-0.2 + i * 0.145, 0.43, 0.78], [0, 1, 0], 0.138, 0.034, raw(0.3), { rough: 1.8 });
    for (const z of [-0.66, 0.66]) { k.board([-0.2, 0, z], [-0.17, 0.42, z], [0, 0, 1], 0.075, 0.05, raw(0.4)); k.board([0.13, 0, z], [0.13, 0.42, z], [0, 0, 1], 0.075, 0.05, raw(0.4)); k.board([0.14, 0.42, z], [0.21, 0.9, z], [0, 0, 1], 0.06, 0.04, raw(0.4)); }
    for (const y of [0.6, 0.78]) k.board([0.155 + (y - 0.42) * 0.12, y, -0.78], [0.155 + (y - 0.42) * 0.12, y, 0.78], [1, 0.14, 0], 0.12, 0.026, raw(0.3));
  });
  // Rain barrel at the corner, crate with the cat's cushion, traps, coils, baskets.
  k.at([-W - 1.68, 0, D - 0.42], 0, () => { bucket(k, 0.27, 0.72, false); k.lathe([[0, 0.6], [0.24, 0.6]], { kind: K.glass, col: [0.5, 0.7, 0.7] }, { seg: 24 }); });
  k.at([-W - 0.42, 0, 2.75], 0, () => {
    for (const y of [0.05, 0.15, 0.25]) { for (const z of [-0.26, 0.26]) k.board([-0.24, y, z], [0.24, y, z], [0, 0, 1], 0.082, 0.014, raw(0.4)); for (const x of [-0.24, 0.24]) k.board([x, y, -0.26], [x, y, 0.26], [1, 0, 0], 0.082, 0.014, raw(0.4)); }
    for (let i = 0; i < 4; i++) k.board([-0.18 + i * 0.12, 0.292, -0.27], [-0.18 + i * 0.12, 0.292, 0.27], [0, 1, 0], 0.112, 0.014, raw(0.4));
    k.loft(Array.from({ length: 12 }, (_, i): P3[] => { const t = i / 11, e = Math.pow(Math.sin(Math.PI * (0.03 + 0.94 * t)), 0.4); return Array.from({ length: 24 }, (_, j): P3 => { const a = (j / 24) * 6.2832; return [Math.cos(a) * 0.2 * (0.8 + 0.2 * e), 0.335 + Math.sin(a) * 0.04 * e - 0.018 * Math.max(0, Math.sin(a)) * e, (t - 0.5) * 0.44]; }); }), cloth([0.46, 0.2, 0.14]));
  });
  k.at([-W - 0.45, 0, 3.55], 0.7, () => trap(k)); k.at([-W - 0.95, 0, 3.6], 0.1, () => trap(k));
  k.at([-W - 0.5, 0, 1.75], 0, () => coil(k, 0.19, 7));
  k.at([-W - 0.36, 0, -3.62], 0.5, () => basket(k, 0.2, 0.24, 1.15, true));
  k.at([-W - 0.95, 0, -3.66], 0, () => bucket(k, 0.15, 0.27, true));
  // Flowerpots by the steps.
  for (const [x, z, R] of [[-W - 1.86, 1.95, 0.12], [-W - 1.84, 2.28, 0.09], [-W - 1.86, -0.62, 0.11]]) k.at([x, 0, z], 0, () => { k.lathe([[0, 0], [R * 0.7, 0], [R, R * 1.5], [R * 1.1, R * 1.52], [R * 1.1, R * 1.75], [R * 0.95, R * 1.75], [R * 0.9, R * 1.5], [0, R * 1.45]], { kind: K.terracotta, col: [1, 1, 1] }, { seg: 24 }); plant(k, R); });
  // Lantern by the door, on an iron hook from the plate; floats and a net along the wall.
  k.tube([[-W - 1.05, roofY(-W - 1.05) - 0.1, 0.75], [-W - 1.05, 2.02, 0.75]], 0.004, iron, 6);
  k.at([-W - 1.05, 1.7, 0.75], 1.2, () => stormLantern(k));
  for (let i = 0; i < 9; i++) k.at([X - 0.02, 1.82 - 0.24 * Math.sin((i / 8) * Math.PI), 1.7 + i * 0.22], new THREE.Euler(1.57, 0, 0.2), () => float_(k, i + 1));
  k.tube(Array.from({ length: 21 }, (_, i): P3 => [X + 0.02, 1.86 - 0.24 * Math.sin((i / 20) * Math.PI), 1.62 + (i / 20) * 1.92]), 0.006, rope, 6);
  nets.push({ nu: 40, nv: 14, size: [2.6, 0.8], at: (u, v) => { const s = Math.sin(u * Math.PI * 4), z = 1.6 + u * 2.0; return [X - 0.03 - 0.07 * v * (0.6 + 0.4 * Math.sin(u * 23)), 1.9 - 0.22 * Math.sin(u * Math.PI) - 0.08 * s * s - v * (0.6 + 0.15 * Math.sin(u * 9 + 1)), z + 0.03 * Math.sin(u * 31) * v]; } });
}

/** Drying rack in the yard with the net he is working on, and his stool. World frame; the net is returned in the hut's. */
export function netYard(k: Kit, ground: (x: number, z: number) => number, world: (x: number, z: number) => [number, number], seat: [number, number], floorY: number): NetShape {
  const X = -7.5, z0 = -4.2, z1 = -1.75, H = 1.27, g = (x: number, z: number) => ground(...world(x, z)), P = (x: number, y: number, z: number): P3 => { const [a, b] = world(x, z); return [a, g(x, z) + y, b]; };
  const pole = (z: number) => (g(X, z0) + (g(X, z1) - g(X, z0)) * ((z - z0) / (z1 - z0))) + H;
  for (const z of [z0 + 0.16, z1 - 0.16]) for (const s of [-1, 1]) k.tube([P(X + s * 0.42, -0.12, z + s * 0.02), P(X + s * 0.12, 0.8, z), P(X - s * 0.1, H + 0.13, z - s * 0.015)], (t) => 0.034 - 0.007 * t, raw(0.5), 9, 0.1);
  { const [a, b] = world(X, z0 - 0.12), [c, d] = world(X, z1 + 0.12); k.tube([[a, pole(z0), b], [(a + c) / 2, (pole(z0) + pole(z1)) / 2 - 0.02, (b + d) / 2], [c, pole(z1), d]], 0.029, raw(0.4), 10, 0.09); }
  k.at([seat[0], ground(...seat), seat[1]], 0.3, () => stool(k, 0.44));
  // Cork floats along the loose edge on the sand, and a ball of twine by the stool.
  for (let i = 0; i < 7; i++) { const z = z0 + 0.2 + i * 0.34 + (i > 3 ? 0.35 : 0), x = -6.86 + 0.09 * Math.sin(i * 2.3); k.at(P(x, 0.035, z), new THREE.Euler(1.45, i * 1.1, 0.3), () => k.lathe([[0, -0.03], [0.028, -0.028], [0.034, -0.01], [0.034, 0.01], [0.028, 0.028], [0, 0.03]], { kind: K.plain, col: [0.36, 0.24, 0.13] }, { seg: 14, wobble: 0.02 })); }
  k.at(P(-6.45, 0.05, -2.62), 0, () => k.lathe([[0, -0.05], [0.03, -0.042], [0.05, -0.01], [0.047, 0.02], [0.026, 0.045], [0, 0.05]], { kind: K.rope, col: [0.32, 0.34, 0.25] }, { seg: 18 }));
  return { nu: 74, nv: 64, size: [2.6, 3.0], at: (u, v) => {
    const z = z0 + 0.06 + u * (z1 - z0 - 0.12) + 0.02 * Math.sin(v * 9 + u * 5), base = g(X, z), top = pole(z) - base + 0.03, fold = Math.sin(u * 47 + 2 * Math.sin(u * 9)), bunch = Math.sin(u * 21 + 1);
    let x: number, y: number;
    if (v < 0.3) { const w = 1 - v / 0.3; x = X - 0.035 - 0.12 * Math.pow(w, 1.4) - 0.03 * fold * w; y = top - 1.08 * w - 0.05 * bunch * w; } else {
      const w = (v - 0.3) / 0.7, lap = Math.exp(-(((u - 0.49) / 0.17) ** 2)), sm = (a: number, b: number, t: number) => { const q = Math.min(1, Math.max(0, (t - a) / (b - a))); return q * q * (3 - 2 * q); };
      // At the sides it falls to the sand and spreads; in the middle it is drawn up over his knees.
      const gx = X + 0.035 + 0.1 * w + 0.52 * sm(0.55, 1, w) + 0.03 * fold * w * (w < 0.62 ? 1 : 0.4), gy = Math.max(0.018 + 0.03 * Math.max(0, fold) + 0.02 * Math.max(0, Math.sin(w * 31 + u * 11)), top - 1.95 * w);
      const lx = X + 0.035 + 0.46 * sm(0, 0.62, w) + 0.3 * sm(0.5, 1, w), ly = top + (0.625 - top) * Math.pow(sm(0, 0.66, w), 0.8) + 0.028 * fold * Math.sin(w * 3.1) + 0.05 * sm(0.72, 1, w) + 0.012 * Math.sin(w * 40);
      x = gx + (lx - gx) * lap; y = gy + (ly - gy) * lap;
    }
    return [x, g(x, z) + y - floorY, z];
  } };
}

export function broom(k: Kit, [a, b]: [P3, P3]) {
  k.tube([a, [(a[0] + b[0]) / 2 + 0.006, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], b], 0.0125, raw(0.3), 9, 0.05);
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A).normalize(), s = new THREE.Vector3(0, 0, 1), f = d.clone().cross(s).normalize();
  for (let i = 0; i < 46; i++) { const u = k.r.range(-1, 1), v = k.r.range(-1, 1), p = A.clone().addScaledVector(d, 0.05).addScaledVector(s, u * 0.02).addScaledVector(f, v * 0.014), q = A.clone().addScaledVector(d, -0.2 - k.r.range(0, 0.03)).addScaledVector(s, u * 0.12).addScaledVector(f, v * 0.045); k.tube([[p.x, p.y, p.z], [q.x, q.y, q.z]], 0.0042, { kind: K.rope, col: [0.52, 0.38, 0.19] }, 5); }
  for (const t of [0.02, 0.05]) { const p = A.clone().addScaledVector(d, t); k.tube(Array.from({ length: 13 }, (_, i): P3 => { const w = (i / 12) * 6.2832, q = p.clone().addScaledVector(s, Math.cos(w) * 0.024).addScaledVector(f, Math.sin(w) * 0.019); return [q.x, q.y, q.z]; }), 0.004, rope, 6); }
}

/** Leggy geranium: stems, round leaves, a few red heads. */
function plant(k: Kit, R: number) {
  const r = k.r;
  for (let i = 0; i < 9; i++) {
    const a = r.range(0, 6.28), L = r.range(1.3, 2.6) * R, x = Math.cos(a) * L * 0.55, z = Math.sin(a) * L * 0.55, y0 = R * 1.5, top: P3 = [x, y0 + L, z];
    k.tube([[Math.cos(a) * R * 0.3, y0, Math.sin(a) * R * 0.3], [x * 0.7, y0 + L * 0.6, z * 0.7], top], 0.003, { kind: K.plain, col: [0.16, 0.2, 0.08] }, 5);
    for (let j = 0; j < 7; j++) { const t = 0.3 + 0.7 * (j / 6), b = j * 2.4 + a, c: P3 = [x * t + Math.cos(b) * 0.035, y0 + L * t + r.range(-0.01, 0.02), z * t + Math.sin(b) * 0.035], q = r.range(0.018, 0.032); k.sheet(5, 5, (u, v): P3 => { const an = (u - 0.5) * 5.4 + b, w = v * q * (1 + 0.1 * Math.cos(an * 6)); return [c[0] + Math.cos(an) * w, c[1] - w * 0.35 + 0.004 * Math.cos(an * 5) * v, c[2] + Math.sin(an) * w]; }, { kind: K.plain, col: [0.1, 0.16, 0.05] }, [0.03, 0.03], 0.0012); }
    if (i % 3 === 0) for (let j = 0; j < 14; j++) { const u = r.range(-1, 1), b = j * 2.4, s = Math.sqrt(1 - u * u); k.at([top[0] + Math.cos(b) * s * 0.02, top[1] + 0.02 + u * 0.014, top[2] + Math.sin(b) * s * 0.02], b, () => k.sheet(2, 2, (p, q): P3 => [(p - 0.5) * 0.016, 0.004 * Math.sin(p * 3), (q - 0.5) * 0.016], { kind: K.plain, col: [0.55, 0.07, 0.05] }, [0.01, 0.01], 0.001)); }
  }
}
