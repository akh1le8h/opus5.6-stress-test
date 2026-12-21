// Where the couple walk: a small web of clear lines through the hut, over the porch, the sand and the jetty.
import { fromHut, fromJetty } from '../world/floor';
import type { XZ } from './gait';

export const PLACES = {
  bed: fromHut(1.18, 1.0), room: fromHut(-0.5, 0.35), doorIn: fromHut(-2.45, 0.74), doorOut: fromHut(-3.6, 0.74),
  stove: fromHut(1.74, -2.38), lamp: fromHut(-1.36, -2.62), chairHim: fromHut(-0.78, -1.75), chairHer: fromHut(-1.62, -0.42),
  porch: fromHut(-4.25, 0.72), bench: fromHut(-4.08, -1.55), sweepN: fromHut(-4.3, -3.0), sweepS: fromHut(-4.15, 2.5),
  steps: fromHut(-5.0, 0.76), yard: fromHut(-6.35, 0.76), net: fromHut(-6.35, -2.15), corner: [3.05, -6.3] as XZ, line: [5.4, -4.75] as XZ, lineEnd: [10.6, -3.85] as XZ,
  shore: fromJetty(-1.1, 0), jetty: fromJetty(0.3, 0), boat: fromJetty(8.92, 0.3), point: fromJetty(13.3, 0.05),
} satisfies Record<string, XZ>;
export type Place = keyof typeof PLACES;
const LINKS: [Place, Place][] = [
  ['bed', 'room'], ['room', 'doorIn'], ['doorIn', 'doorOut'], ['doorOut', 'porch'], ['room', 'stove'], ['room', 'chairHim'], ['chairHim', 'lamp'], ['chairHim', 'stove'], ['room', 'chairHer'], ['chairHer', 'doorIn'],
  ['porch', 'bench'], ['bench', 'sweepN'], ['porch', 'sweepS'], ['porch', 'steps'], ['steps', 'yard'], ['yard', 'net'], ['yard', 'corner'], ['corner', 'line'], ['line', 'lineEnd'], ['yard', 'shore'], ['net', 'shore'], ['shore', 'jetty'], ['jetty', 'boat'], ['boat', 'point'],
];
const dist = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Shortest way from one place to another, both included. */
export function route(from: Place, to: Place): Place[] {
  const best = new Map<Place, { d: number; via: Place | null }>([[from, { d: 0, via: null }]]), open = new Set<Place>([from]);
  while (open.size) {
    const n = [...open].reduce((a, b) => (best.get(a)!.d <= best.get(b)!.d ? a : b));
    open.delete(n);
    if (n === to) break;
    for (const [a, b] of LINKS) { const m = a === n ? b : b === n ? a : null; if (!m) continue; const d = best.get(n)!.d + dist(PLACES[n], PLACES[m]); if (d < (best.get(m)?.d ?? 1e9)) { best.set(m, { d, via: n }); open.add(m); } }
  }
  const out: Place[] = [];
  for (let n: Place | null = to; n; n = best.get(n)?.via ?? null) out.unshift(n);
  return out;
}
