// The loading page's map: a small chart of the cove, drawn from the same numbers that shape the ground.
import { BOAT, HUT, JETTY, LAUNDRY, PATHS, ROCKS, SHORE, TREE } from '../world/layout';
import { baseHeight } from '../world/heightfield';
import { smoothOpen } from '../world/math';

const X0 = -27, X1 = 21, Z0 = -26, Z1 = 26;
const n = (v: number) => v.toFixed(2), path = (p: number[][], close = false) => `M${p.map(([x, z]) => `${n(x)} ${n(z)}`).join('L')}${close ? 'Z' : ''}`;

/** Line of equal height, traced on a coarse grid (marching squares). */
function contour(level: number, h: number[][], s: number): string {
  let d = '';
  for (let j = 0; j < h.length - 1; j++) for (let i = 0; i < h[0].length - 1; i++) {
    const v = [h[j][i], h[j][i + 1], h[j + 1][i + 1], h[j + 1][i]].map((q) => q - level), at = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], cut: number[][] = [];
    for (let k = 0; k < 4; k++) { const a = v[k], b = v[(k + 1) % 4]; if (a < 0 !== b < 0) { const t = a / (a - b), p = at[k], q = at[(k + 1) % 4]; cut.push([X0 - 12 + (p[0] + (q[0] - p[0]) * t) * s, Z0 - 12 + (p[1] + (q[1] - p[1]) * t) * s]); } }
    for (let k = 0; k + 1 < cut.length; k += 2) d += `M${n(cut[k][0])} ${n(cut[k][1])}L${n(cut[k + 1][0])} ${n(cut[k + 1][1])}`;
  }
  return d;
}

/** Groups carry the loading fraction at which they appear. */
export function chart(): string {
  const s = 0.75, M = 12, h = Array.from({ length: Math.round((Z1 - Z0 + 2 * M) / s) + 1 }, (_, j) => Array.from({ length: Math.round((X1 - X0 + 2 * M) / s) + 1 }, (_, i) => baseHeight(X0 - M + i * s, Z0 - M + j * s, true)));
  const shore = smoothOpen(SHORE.filter(([, z]) => z > -55 && z < 60), 0.8), c = Math.cos(HUT.yaw), q = Math.sin(HUT.yaw), H = (x: number, z: number) => [HUT.x + c * x + q * z, HUT.z - q * x + c * z];
  const rect = (x0: number, z0: number, x1: number, z1: number) => path([H(x0, z0), H(x1, z0), H(x1, z1), H(x0, z1)], true);
  const jl = Math.hypot(JETTY.x1 - JETTY.x0, JETTY.z1 - JETTY.z0), jx = (JETTY.x1 - JETTY.x0) / jl, jz = (JETTY.z1 - JETTY.z0) / jl, J = (a: number, b: number) => [JETTY.x0 + jx * a - jz * b, JETTY.z0 + jz * a + jx * b];
  const planks = Array.from({ length: 15 }, (_, i) => `M${J(i, -0.75).map(n).join(' ')}L${J(i, 0.75).map(n).join(' ')}`).join('');
  const rock = (r: (typeof ROCKS)[number]) => path(Array.from({ length: 11 }, (_, i) => { const a = (i / 11) * 6.2832, k = r.r * (0.86 + 0.2 * Math.sin(i * 2.4 + r.seed)), x = Math.cos(a) * k, z = Math.sin(a) * k * r.asp; return [r.x + x * Math.cos(r.yaw) + z * Math.sin(r.yaw), r.z - x * Math.sin(r.yaw) + z * Math.cos(r.yaw)]; }), true);
  // Real soundings: metres of water at mean level.
  const deep = [[-11.5, -14.6], [-17.2, -12.6], [-23.6, -15.2], [-10.8, -5.6], [-16.4, -4.2], [-23.2, -5.4], [-9.6, 1.2], [-15.2, 3.4], [-22.4, 5.2], [-13.6, 10.2], [-20.4, 13.4]].map(([x, z]) => `<text x="${x}" y="${z}" class="depth">${(-baseHeight(x, z, true)).toFixed(1).replace('.', '<tspan class="tenth" dy=".35">')}</tspan></text>`).join('');
  const boat = path(Array.from({ length: 13 }, (_, i) => { const t = i / 12, a = t * 6.2832, x = Math.cos(a) * 2.15, z = Math.sin(a) * 0.78 * (x > 0 ? Math.sqrt(1 - x / 2.3) : 1); return [BOAT.x + x * Math.cos(BOAT.yaw) + z * Math.sin(BOAT.yaw), BOAT.z - x * Math.sin(BOAT.yaw) + z * Math.cos(BOAT.yaw)]; }), true);
  const crown = path(Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * 6.2832, r = 4.1 + 0.45 * Math.sin(a * 9) + 0.5 * Math.sin(a * 2 + 1); return [TREE.x - 2.2 + Math.cos(a) * r, TREE.z - 1.2 + Math.sin(a) * r * 0.86]; }), true);
  return `<svg class="chart" viewBox="${X0} ${Z0} ${X1 - X0} ${Z1 - Z0}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Chart of the cove: hut and jetty in the north, the old tree in the south, open sea to the west">
<g data-at="0"><path class="shore" d="${path(shore)}"/></g>
<g data-at="0.06"><path class="iso" d="${contour(-0.5, h, s)}"/><path class="iso far" d="${contour(-1.5, h, s)}"/><path class="iso" d="${contour(1.1, h, s)}"/></g>
<g data-at="0.2">${PATHS.map((p) => `<path class="track" d="${path(smoothOpen(p, 0.6))}"/>`).join('')}</g>
<g data-at="0.45">${ROCKS.map((r) => `<path class="rock" d="${rock(r)}"/>`).join('')}</g>
<g data-at="0.55"><path class="crown" d="${crown}"/><circle class="solid" cx="${TREE.x}" cy="${TREE.z}" r=".5"/><text x="${TREE.x + 2.9}" y="${TREE.z + 1.2}">Old tree</text></g>
<g data-at="0.62"><path class="roof" d="${rect(-3, -4, 3, 4)}"/><path class="line" d="${rect(-5.1, -4, -3, 4)}"/><path class="line" d="M${H(0, -4).map(n).join(' ')}L${H(0, 4).map(n).join(' ')}"/><path class="line" d="${planks}M${J(0, -0.75).map(n).join(' ')}L${J(jl, -0.75).map(n).join(' ')}L${J(jl, 0.75).map(n).join(' ')}L${J(0, 0.75).map(n).join(' ')}"/><path class="line" d="M${LAUNDRY.x0} ${LAUNDRY.z0}L${LAUNDRY.x1} ${LAUNDRY.z1}"/><path class="roof" d="${boat}"/><text x="${HUT.x + 3.9}" y="${HUT.z + 0.4}">Hut</text><text x="-5.4" y="-12.5">Jetty</text><text x="${LAUNDRY.x1 + 0.7}" y="${LAUNDRY.z1 + 0.5}">Washing line</text></g>
<g data-at="0.72">${deep}</g>
<g data-at="0"><path class="line" d="M17.6 -19.4V-23.4M16.9 -22.2L17.6 -23.8L18.3 -22.2"/><text x="17.6" y="-24.3" text-anchor="middle">N</text><path class="line" d="M9 23.6V24.2H19V23.6M14 24.2V23.8"/><text x="9" y="23.1" text-anchor="middle">0</text><text x="19" y="23.1" text-anchor="middle">10 m</text></g>
</svg>`;
}
