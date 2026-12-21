// Every sound of the cove, computed sample by sample. Runs in a worker; the results are played by scape.ts.
import { Rng } from '../world/math';

export const RATE = 44100;
export type Bank = Record<string, Float32Array>;
const TAU = Math.PI * 2;

/** Second-order filter (RBJ cookbook). */
class Biquad {
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0; private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  constructor(readonly kind: 'lp' | 'hp' | 'bp', f: number, q = 0.707) { this.tune(f, q); }
  tune(f: number, q = 0.707) {
    const w = (TAU * Math.min(f, RATE * 0.45)) / RATE, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
    const [b0, b1, b2] = this.kind === 'lp' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : this.kind === 'hp' ? [(1 + c) / 2, -(1 + c), (1 + c) / 2] : [al, 0, -al];
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = (-2 * c) / a0; this.a2 = (1 - al) / a0;
  }
  run(x: number) { const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; }
}

const make = (sec: number, f: (t: number, i: number) => number) => { const n = Math.round(sec * RATE), o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = f(i / RATE, i); return o; };
function level(a: Float32Array, peak = 0.9) { let m = 1e-9; for (const v of a) m = Math.max(m, Math.abs(v)); for (let i = 0; i < a.length; i++) a[i] *= peak / m; return a; }
/** Folds the tail of a take over its head so it repeats without a seam. */
function loop(a: Float32Array, over: number, peak = 0.9) { const k = Math.round(over * RATE), n = a.length - k, o = a.slice(0, n); for (let i = 0; i < k; i++) { const t = i / k; o[i] = a[i] * Math.sqrt(t) + a[n + i] * Math.sqrt(1 - t); } return level(o, peak); }
/** Short fades against clicks. */
function edges(a: Float32Array, inn = 0.002, out = 0.02) { const p = Math.round(inn * RATE), q = Math.round(out * RATE); for (let i = 0; i < p; i++) a[i] *= i / p; for (let i = 0; i < q; i++) a[a.length - 1 - i] *= i / q; return a; }
const bump = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));
const hann = (x: number) => (x <= 0 || x >= 1 ? 0 : 0.5 - 0.5 * Math.cos(x * TAU));

// ------------------------------------------------------------------------------------------ noise beds
function pink(r: Rng) { let a = 0, b = 0, c = 0; return () => { const w = r.range(-1, 1); a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913; return (a + b + c + w * 0.1848) * 0.2; }; }
function brown(r: Rng) { let a = 0; return () => { a = a * 0.9985 + r.range(-1, 1) * 0.05; return a; }; }

/** One rising bubble: a short sine that climbs in pitch as it closes. */
function bubble(o: Float32Array, at: number, f: number, tau: number, amp: number) {
  const i0 = Math.round(at * RATE), n = Math.round(tau * 6 * RATE); let ph = 0;
  for (let i = 0; i < n && i0 + i < o.length; i++) { const t = i / RATE, e = Math.exp(-t / tau) * Math.min(1, t / 0.002); ph += (f * (1 + (0.8 * t) / (tau * 4))) / RATE; o[i0 + i] += Math.sin(ph * TAU) * e * amp; }
}

function lapping(r: Rng) {
  const o = new Float32Array(Math.round(11 * RATE)), lp = new Biquad('lp', 620), n = pink(r);
  for (let i = 0; i < o.length; i++) { const t = i / RATE; o[i] = lp.run(n()) * (0.16 + 0.34 * Math.pow(Math.max(0, Math.sin(t * 1.9 + 1.2 * Math.sin(t * 0.7))), 3)); }
  for (let t = 0; t < 10.6;) { const busy = 0.25 + Math.pow(Math.max(0, Math.sin(t * 1.9 + 1.2 * Math.sin(t * 0.7) - 0.5)), 2); t += -Math.log(1 - r.next()) / (9 * busy); const f = 260 * Math.pow(4.2, r.next()); bubble(o, t, f, r.range(0.008, 0.026) * Math.sqrt(500 / f), r.range(0.04, 0.24)); }
  return loop(o, 1);
}
/** Foam dying on the sand: thousands of tiny bubbles bursting. */
function fizz(r: Rng) {
  const o = new Float32Array(Math.round(7 * RATE)), hp = new Biquad('hp', 2600), bp = new Biquad('bp', 5600, 0.6);
  for (let i = 0; i < o.length; i++) { const tick = r.next() < 0.035 ? r.range(-1, 1) * Math.pow(r.next(), 3) * 6 : 0; o[i] = hp.run(tick) * 0.7 + bp.run(r.range(-1, 1)) * 0.35; }
  return loop(o, 1);
}
function crackle(r: Rng) {
  const o = new Float32Array(Math.round(10 * RATE)), lp = new Biquad('lp', 130), n = brown(r), roar = new Biquad('bp', 420, 0.5), m = pink(r);
  for (let i = 0; i < o.length; i++) { const t = i / RATE; o[i] = lp.run(n()) * 0.5 + roar.run(m()) * 0.09 * (1 + 0.5 * Math.sin(t * 7) * Math.sin(t * 2.3)); }
  for (let t = 0; t < 9.8;) { t += -Math.log(1 - r.next()) / 11; const a = Math.pow(r.next(), 5) * 0.85 + 0.03, f = r.range(900, 5200), d = r.range(0.0006, 0.0035), i0 = Math.round(t * RATE); for (let i = 0; i < d * 7 * RATE && i0 + i < o.length; i++) o[i0 + i] += Math.sin((i / RATE) * f * TAU) * Math.exp(-i / RATE / d) * a * (0.6 + 0.4 * r.range(-1, 1)); }
  return loop(o, 0.6);
}

// ------------------------------------------------------------------------------------------ animals
interface Note { t: number; d: number; f: [number, number, number]; a: number; rough: number }
/** Gull voice: a harsh, overblown tone whose pitch leaps up and falls away. */
function gull(r: Rng, notes: Note[]) {
  const end = Math.max(...notes.map((n) => n.t + n.d)) + 0.12, o = new Float32Array(Math.round(end * RATE)), form = (f: number) => 0.32 * bump(f, 1150, 520) + bump(f, 2350, 820) + 0.55 * bump(f, 3900, 900) + 0.12 * bump(f, 6000, 1500);
  for (const n of notes) {
    const i0 = Math.round(n.t * RATE), N = Math.round(n.d * RATE), bp = new Biquad('bp', 2600, 0.8), det = r.range(-0.02, 0.02); let ph = r.next();
    for (let i = 0; i < N; i++) {
      const x = i / N, up = Math.min(1, x / 0.22), f = (x < 0.22 ? n.f[0] + (n.f[1] - n.f[0]) * (0.5 - 0.5 * Math.cos(up * Math.PI)) : n.f[1] + (n.f[2] - n.f[1]) * Math.pow((x - 0.22) / 0.78, 1.25)) * (1 + det + 0.006 * Math.sin(i / 260));
      ph += f / RATE;
      let s = 0; for (let k = 1; k <= 8; k++) s += form(f * k) * Math.sin(ph * k * TAU + k * 0.7);
      const env = Math.min(1, x / 0.07) * Math.pow(1 - x, 0.7) * (1 + 0.25 * bump(x, 0.25, 0.12)), rough = 1 + n.rough * Math.sin(ph * TAU * 0.5) + n.rough * 0.5 * Math.sin((i / RATE) * 78 * TAU);
      o[i0 + i] += (s * rough + bp.run(r.range(-1, 1)) * 0.5) * env * n.a;
    }
  }
  return edges(level(o));
}
const gulls = (r: Rng): Float32Array[] => {
  const kyow = (t: number, k = 1, a = 1, d = 0.42): Note => ({ t, d, f: [720 * k, 1240 * k, 820 * k], a, rough: 0.28 });
  const ha = (t: number, k = 1, a = 1): Note => ({ t, d: 0.15, f: [830 * k, 1080 * k, 900 * k], a, rough: 0.34 });
  return [
    gull(r, [kyow(0, 1, 1), kyow(0.62, 1.03, 0.9)]),
    gull(r, [{ t: 0, d: 0.72, f: [560, 980, 740], a: 1, rough: 0.16 }]), // mew
    // Long call: a couple of drawn notes, then a volley.
    gull(r, [kyow(0, 0.9, 0.7, 0.5), kyow(0.66, 1.0, 0.9, 0.55), ...Array.from({ length: 7 }, (_, i) => kyow(1.38 + i * 0.29, 1.12 - i * 0.018, 1 - i * 0.075, 0.27))]),
    gull(r, [ha(0), ha(0.2, 1.02), ha(0.4, 1.0, 0.9)]),
    gull(r, [kyow(0, 0.94, 1, 0.5)]),
  ];
};

/** Field cricket: three-pulse chirps, with the small unevenness of an insect that is a little cold. */
function cricket(r: Rng, f0: number, gap: number) {
  const o = new Float32Array(Math.round(9 * RATE));
  for (let t = 0.05; t < 8.85; t += gap * r.range(0.94, 1.07)) {
    const n = r.next() < 0.2 ? 4 : 3, a = r.range(0.75, 1);
    for (let k = 0; k < n; k++) { const i0 = Math.round((t + k * 0.0215) * RATE), N = Math.round(0.0145 * RATE), f = f0 * (1 - 0.012 * k); for (let i = 0; i < N && i0 + i < o.length; i++) { const x = i / N; o[i0 + i] += (Math.sin((i / RATE) * f * (1 - 0.02 * x) * TAU) + 0.06 * Math.sin((i / RATE) * f * 2 * TAU)) * hann(x) * a * (0.65 + 0.35 * (k / n)); } }
  }
  return level(o, 0.8);
}
/** Tree crickets further off: one soft unbroken trill. */
const trill = () => { const f = 2950; return level(make(6, (t) => Math.sin(t * f * TAU + 0.3 * Math.sin(t * 5)) * Math.pow(0.5 + 0.5 * Math.sin(t * 46 * TAU), 1.6) * (0.75 + 0.25 * Math.sin((t / 6) * TAU * 2))), 0.7); };

// ------------------------------------------------------------------------------------------ wood, rope, water
/** Stick and slip: a run of small jerks ringing the timber. */
function creak(r: Rng, dur: number, base: number, hard: number) {
  const o = new Float32Array(Math.round((dur + 0.2) * RATE)), modes = [[205, 0.034, 1], [455, 0.024, 0.85], [770, 0.017, 0.62], [1260, 0.011, 0.4], [2080, 0.006, 0.22 * hard]].map(([f, d, a]) => [f * base * r.range(0.95, 1.06), d, a]);
  for (let t = 0; t < dur;) {
    const x = t / dur, rate = (26 + 62 * Math.pow(Math.sin(x * Math.PI), 1.4)) * r.range(0.82, 1.2), a = Math.pow(Math.sin(Math.min(1, x * 1.08) * Math.PI), 0.6) * r.range(0.5, 1), i0 = Math.round(t * RATE), glide = 1 + 0.07 * Math.sin(x * 3);
    for (const [f, d, m] of modes) for (let i = 0; i < d * 6 * RATE && i0 + i < o.length; i++) o[i0 + i] += Math.sin((i / RATE) * f * glide * TAU) * Math.exp(-i / RATE / d) * m * a;
    t += 1 / rate;
  }
  return edges(level(o));
}
function slap(r: Rng) {
  const lp = new Biquad('lp', 900, 0.9), o = make(0.9, (t) => { lp.tune(240 + 1500 * Math.exp(-t * 14), 0.9); return lp.run(r.range(-1, 1)) * Math.min(1, t / 0.012) * Math.exp(-t * 7.5); });
  for (let i = 0; i < 9; i++) bubble(o, r.range(0.05, 0.55), r.range(300, 900), r.range(0.01, 0.025), r.range(0.04, 0.12));
  return edges(level(o), 0.002, 0.1);
}

// ------------------------------------------------------------------------------------------ household
function sweep(r: Rng, dur: number) {
  const hp = new Biquad('hp', 1500), hi = new Biquad('bp', 5200, 0.5), body = new Biquad('bp', 330, 0.8), grain = new Biquad('lp', 240);
  return edges(level(make(dur, (t) => {
    const x = t / dur, env = Math.pow(Math.sin(Math.pow(x, 0.62) * Math.PI), 1.3), w = r.range(-1, 1), g = 0.35 + 5 * Math.abs(grain.run(Math.pow(r.range(-1, 1), 3)));
    return (hp.run(w) * 0.6 + hi.run(w) * 0.9) * g * env + body.run(w) * 0.5 * env * (0.6 + 0.4 * Math.sin(t * 90));
  })), 0.01, 0.05);
}
/** Struck object: a click and its ringing modes. */
function struck(r: Rng, modes: [number, number, number][], click: number, dur: number) {
  const v = r.range(0.96, 1.05), m = modes.map(([f, d, a]) => [f * v * r.range(0.985, 1.015), d * r.range(0.8, 1.2), a * r.range(0.7, 1.2), r.next()]), hp = new Biquad('hp', 1200);
  return edges(level(make(dur, (t) => m.reduce((s, [f, d, a, p]) => s + Math.sin(t * f * TAU + p) * Math.exp(-t / d) * a, 0) + hp.run(r.range(-1, 1)) * Math.exp(-t / 0.0022) * click)), 0.0004, 0.03);
}
const POT: [number, number, number][] = [[545, 0.13, 1], [1185, 0.17, 0.75], [1940, 0.1, 0.5], [2790, 0.06, 0.32], [4120, 0.03, 0.2]], IRON: [number, number, number][] = [[832, 0.5, 0.9], [1493, 0.42, 1], [2412, 0.3, 0.7], [3560, 0.22, 0.5], [5030, 0.14, 0.35], [6720, 0.09, 0.2]];
function sandStep(r: Rng) {
  const a = new Biquad('bp', 1500, 0.5), b = new Biquad('bp', 3600, 0.7), lo = new Biquad('lp', 170), g = new Biquad('lp', 420);
  return edges(level(make(0.34, (t) => { const env = bump(t, 0.055, 0.032) + 0.8 * bump(t, 0.165, 0.055), w = r.range(-1, 1), k = 0.3 + 6 * Math.abs(g.run(Math.pow(r.range(-1, 1), 3))); return (a.run(w) + 0.55 * b.run(w)) * k * env + lo.run(w) * bump(t, 0.04, 0.02) * 1.6; })), 0.004, 0.05);
}
const woodStep = (r: Rng) => { const lp = new Biquad('lp', 1300), v = r.range(0.92, 1.1); return edges(level(make(0.36, (t) => { const h = (q: number) => (q < 0 ? 0 : Math.sin(q * 92 * v * TAU) * Math.exp(-q / 0.05) + 0.6 * Math.sin(q * 171 * v * TAU) * Math.exp(-q / 0.035) + 0.28 * Math.sin(q * 318 * v * TAU) * Math.exp(-q / 0.02)); return h(t) + 0.45 * h(t - 0.11) + lp.run(r.range(-1, 1)) * (Math.exp(-t / 0.006) * 0.6 + bump(t, 0.115, 0.012) * 0.3); })), 0.0008, 0.05); };
function flap(r: Rng) { const lp = new Biquad('lp', 520), hp = new Biquad('hp', 90); return edges(level(make(0.42, (t) => { const e = Math.min(1, t / 0.018) * Math.exp(-t * 11) + 0.5 * bump(t, 0.17, 0.03); lp.tune(300 + 900 * Math.exp(-t * 20)); return hp.run(lp.run(r.range(-1, 1))) * e; })), 0.002, 0.08); }
function match(r: Rng) { const hp = new Biquad('hp', 2200), bp = new Biquad('bp', 900, 0.5); return edges(level(make(1.25, (t) => { const w = r.range(-1, 1); return hp.run(w) * bump(t, 0.09, 0.05) * (0.6 + 0.4 * Math.sin(t * 700)) + (bp.run(w) * 1.6 + hp.run(w) * 0.25) * Math.min(1, Math.max(0, t - 0.13) / 0.03) * Math.exp(-Math.max(0, t - 0.13) * 5.5); })), 0.003, 0.2); }

/** The whole library, by name. */
export function renderSounds(): Bank {
  const r = new Rng(4711), p = pink(r), p2 = pink(r), b = brown(r), out: Bank = {
    white: loop(make(6.5, () => r.range(-1, 1)), 0.5, 0.8), pinkA: loop(make(9, () => p()), 1), pinkB: loop(make(8.3, () => p2()), 1), brown: loop(make(9.5, () => b()), 1),
    lapping: lapping(r), fizz: fizz(r), crackle: crackle(r), trill: trill(),
    cricket0: cricket(r, 4520, 0.52), cricket1: cricket(r, 4780, 0.61), cricket2: cricket(r, 4310, 0.47), match: match(r),
  };
  gulls(r).forEach((g, i) => (out[`gull${i}`] = g));
  for (let i = 0; i < 4; i++) { out[`creak${i}`] = creak(r, r.range(0.5, 1.15), [0.82, 1, 1.18, 0.7][i], 1); out[`tock${i}`] = struck(r, POT, 0.5, 0.6); out[`sand${i}`] = sandStep(r); out[`wood${i}`] = woodStep(r); }
  for (let i = 0; i < 2; i++) { out[`rope${i}`] = creak(r, r.range(0.35, 0.6), 2.1 + i * 0.4, 2); out[`slap${i}`] = slap(r); out[`clank${i}`] = struck(r, IRON, 0.35, 1.3); out[`flap${i}`] = flap(r); }
  for (let i = 0; i < 3; i++) out[`sweep${i}`] = sweep(r, r.range(0.72, 0.9));
  return out;
}
