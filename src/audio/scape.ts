// The living soundscape: loops and one-shots placed in the world, driven by the same swell, wind, fire and people
// that you see. Nothing is created until the visitor's first click or key, as browsers require.
import * as THREE from 'three/webgpu';
import { fromHut, fromJetty, toHut } from '../world/floor';
import { BOAT, HUT, TREE } from '../world/layout';
import { Rng, sat, smooth } from '../world/math';
import type { Sound } from '../life/couple';
import { RATE, type Bank } from './render';

export interface Hearing {
  camera: THREE.PerspectiveCamera; night: number; gust: number;
  /** Height of the incoming swell (m) at a point, `lag` seconds ago. */ swell: (x: number, z: number, lag: number) => number;
  lamp: number; fire: number; cooking: number; grass: number; washing: number;
}
type V = THREE.Vector3;
const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), hut = (x: number, y: number, z: number) => { const [a, b] = fromHut(x, z); return P(a, HUT.floor + y, b); };

/** Where waves break, from north to south. */
const SHORE_AT: [number, number][] = [[-10.4, -15.4], [-6.0, -6.2], [-4.5, 2.6], [-7.0, 13.6]];
const CRICKETS: [number, number][] = [[12.6, -5.4], [6.6, 1.8], [10.4, 8.6], [5.2, 21.4], [14.8, -14.0], [16.5, 1.5]];

interface Loop { gain: GainNode; pan: PannerNode | null; filter: BiquadFilterNode | null }
interface Shore { x: number; z: number; rumble: Loop; crash: Loop; hiss: Loop; crashNow: number; hissNow: number }

export class Soundscape {
  private ctx: BaseAudioContext | null = null;
  /** Recording offline: runs whenever it is told to, and listens once per film frame. */
  private tape = false; private held = 0;
  private buf = new Map<string, AudioBuffer>();
  private master!: GainNode;
  private meter!: AnalyserNode;
  private outF!: BiquadFilterNode; private outG!: GainNode;
  private inF!: BiquadFilterNode; private inG!: GainNode; private wet!: GainNode;
  private shores: Shore[] = [];
  private loops!: Record<'farL' | 'farR' | 'wind' | 'leaves' | 'grass' | 'lamp' | 'fire' | 'simmer' | 'trill', Loop>;
  private crickets: { l: Loop; at: V; hush: number; on: number }[] = [];
  private voices = 0;
  private boatIn = 2; private farGull = 9; private flapIn = 1;
  private readonly r = new Rng(77);
  private muted = false;
  private volume = 1;

  constructor(private readonly bank: Promise<Bank>) {}

  get running() { return this.ctx?.state === 'running'; }

  /** Call from a click, tap or key press. */
  async start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') await (this.ctx as AudioContext).resume(); return; }
    await this.wire((this.ctx = new AudioContext({ latencyHint: 'interactive' })));
    this.fade();
  }

  /** Film mode: everything from now on is heard by `c`, from its own zero. */
  async record(c: OfflineAudioContext) {
    this.tape = true; this.held = 0; this.voices = 0; this.shores = []; this.buf.clear(); this.ctx = c;
    await this.wire(c); this.master.gain.value = 0.95;
  }

  private async wire(c: BaseAudioContext) {
    const bank = await this.bank;
    for (const [k, a] of Object.entries(bank)) { const b = c.createBuffer(1, a.length, RATE); b.copyToChannel(a as Float32Array<ArrayBuffer>, 0); this.buf.set(k, b); }
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.008; comp.release.value = 0.25;
    this.master = c.createGain(); this.master.gain.value = 0;
    this.meter = c.createAnalyser(); this.meter.fftSize = 2048;
    this.master.connect(comp); comp.connect(this.meter); this.meter.connect(c.destination);
    const bus = () => { const f = c.createBiquadFilter(), g = c.createGain(); f.type = 'lowpass'; f.frequency.value = 20000; f.Q.value = 0.3; f.connect(g); g.connect(this.master); return [f, g] as const; };
    [this.outF, this.outG] = bus(); [this.inF, this.inG] = bus();
    // A small wooden room: short, dull echo for whatever happens inside.
    const room = c.createConvolver(), n = Math.round(0.42 * c.sampleRate), ir = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < n; i++) { const t = i / c.sampleRate, k = Math.exp(-t * 16); lp += (this.r.range(-1, 1) - lp) * (0.5 * Math.exp(-t * 6) + 0.12); d[i] = lp * k * (t < 0.004 ? 0 : 1); } }
    room.buffer = ir; this.wet = c.createGain(); this.wet.gain.value = 0; this.inF.connect(room); room.connect(this.wet); this.wet.connect(this.master);
    this.build();
  }

  private build() {
    for (const [x, z] of SHORE_AT) { const at = P(x, 0.1, z); this.shores.push({ x, z, rumble: this.loop('pinkA', this.outF, { at, ref: 5, lp: 340, rate: this.r.range(0.9, 1.1) }), crash: this.loop('pinkB', this.outF, { at, ref: 4, bp: 1050, q: 0.35, rate: this.r.range(0.92, 1.08) }), hiss: this.loop('fizz', this.outF, { at, ref: 3, rate: this.r.range(0.85, 1.05) }), crashNow: 0, hissNow: 0 }); }
    const lamp = hut(-1.95, 0.97, -2.08), fire = hut(1.83, 0.3, -2.7);
    this.loops = {
      farL: this.loop('brown', this.outF, { at: P(-90, 0, -60), ref: 90, lp: 460 }), farR: this.loop('pinkA', this.outF, { at: P(-90, 0, 60), ref: 90, lp: 380, rate: 0.83 }),
      wind: this.loop('pinkB', this.outF, { bp: 420, q: 0.5, rate: 0.71 }), leaves: this.loop('white', this.outF, { at: P(TREE.x - 2.4, 5.2, TREE.z - 1.4), ref: 4.5, bp: 3600, q: 0.45 }), grass: this.loop('white', this.outF, { bp: 5200, q: 0.5, rate: 0.93 }),
      lamp: this.loop('white', this.inF, { at: lamp, ref: 0.45, roll: 1.5, bp: 4700, q: 0.7, rate: 0.88 }), fire: this.loop('crackle', this.inF, { at: fire, ref: 0.9 }), simmer: this.loop('lapping', this.inF, { at: hut(1.75, 0.95, -3.15), ref: 0.6, bp: 1500, q: 0.4, rate: 2.1 }),
      trill: this.loop('trill', this.outF, { at: P(34, 6, 6), ref: 30 }),
    };
    // Water among the posts, under the boat and round the rocks.
    for (const [x, z, g, rate] of [[...fromJetty(6, 0), 0.5, 1], [...fromJetty(12, 0), 0.6, 0.86], [BOAT.x, BOAT.z, 0.65, 0.78], [-8.8, -3.0, 0.5, 0.93]] as number[][]) this.loop('lapping', this.outF, { at: P(x, 0.1, z), ref: 1.7, rate }).gain.gain.value = g;
    this.crickets = CRICKETS.map(([x, z], i) => ({ l: this.loop(`cricket${i % 3}`, this.outF, { at: P(x, 1.4, z), ref: 2.4, rate: this.r.range(0.96, 1.04) }), at: P(x, 1.4, z), hush: 0, on: 0 }));
  }

  private loop(name: string, to: AudioNode, o: { at?: V; ref?: number; roll?: number; lp?: number; bp?: number; q?: number; rate?: number }): Loop {
    const c = this.ctx!, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.buf.get(name)!; s.loop = true; s.playbackRate.value = o.rate ?? 1; g.gain.value = 0;
    let n: AudioNode = s, filter: BiquadFilterNode | null = null;
    if (o.lp || o.bp) { filter = c.createBiquadFilter(); filter.type = o.lp ? 'lowpass' : 'bandpass'; filter.frequency.value = (o.lp ?? o.bp)!; filter.Q.value = o.q ?? 0.6; n.connect(filter); n = filter; }
    n.connect(g);
    const pan = o.at ? this.panner(o.at, o.ref ?? 2, o.roll ?? 1.1) : null;
    if (pan) { g.connect(pan); pan.connect(to); } else g.connect(to);
    s.start(0, this.r.range(0, s.buffer.duration * 0.9));
    return { gain: g, pan, filter };
  }

  private panner(at: V, ref: number, roll: number): PannerNode {
    const p = this.ctx!.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = roll; p.maxDistance = 200;
    p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z;
    return p;
  }

  private static indoors(p: V) { const [x, z] = toHut(p.x, p.z); return Math.abs(x) < 3 && Math.abs(z) < 4 && p.y > HUT.floor - 0.1; }

  /** One-shot at a place, or in the listener's own body when `at` is null. */
  play(name: string, at: V | null, gain: number, rate = 1, ref = 2) {
    const c = this.ctx, b = this.buf.get(name);
    if (!c || !b || (!this.tape && (this.voices > 28 || c.state !== 'running'))) return;
    const s = c.createBufferSource(), g = c.createGain(), to = at && Soundscape.indoors(at) ? this.inF : at ? this.outF : this.master;
    s.buffer = b; s.playbackRate.value = rate; g.gain.value = gain; s.connect(g);
    if (at) { const p = this.panner(at, ref, 1.15); g.connect(p); p.connect(to); } else g.connect(to);
    this.voices++; s.onended = () => { this.voices--; g.disconnect(); };
    s.start();
  }
  private any(name: string, n: number) { return `${name}${this.r.int(n)}`; }

  /** What hands and feet do. */
  act(s: Sound, at: V, gain: number) {
    const v = this.r.range(0.93, 1.08);
    switch (s) {
      case 'step': this.play(gain > 0.6 ? this.any('wood', 4) : this.any('sand', 4), at, gain * 0.62, v, 1.6); break;
      case 'sweep': this.play(this.any('sweep', 3), at, 0.55, v, 1.8); break;
      case 'stir': this.play(this.any('tock', 4), at, 0.42, v, 1.3); if (this.r.next() < 0.6) setTimeout(() => this.play(this.any('tock', 4), at, 0.3, v * 1.04, 1.3), 170); if (this.r.next() < 0.22) setTimeout(() => this.play(this.any('clank', 2), at, 0.2, v, 1.3), 420); break;
      case 'haul': this.play(this.any('rope', 2), at, 0.5 * gain, v, 1.6); break;
      case 'peg': case 'cloth': this.play(this.any('flap', 2), at, 0.5, v * 1.1, 1.8); break;
      case 'light': this.play('match', at, 0.5, 1, 1.4); break;
    }
  }
  gull(at: V) { this.play(this.any('gull', 5), at, 0.75, this.r.range(0.94, 1.06), 7); }
  /** The visitor's own feet. */
  footstep(kind: 'sand' | 'wood' | 'water' | 'stone', gain: number) {
    if (kind === 'water') this.play(this.any('slap', 2), null, 0.2 * gain, this.r.range(1.1, 1.35)); else this.play(this.any(kind === 'sand' ? 'sand' : 'wood', 4), null, (kind === 'sand' ? 0.2 : kind === 'stone' ? 0.13 : 0.26) * gain, this.r.range(0.92, 1.1) * (kind === 'stone' ? 1.5 : 1));
  }

  update(dt: number, h: Hearing) {
    const c = this.ctx;
    if (!c || !this.loops || (!this.tape && c.state !== 'running')) return;
    if (this.tape) { this.held += dt; if (this.held < 1 / 24 - 1e-6) return; dt = this.held; this.held = 0; }
    const now = c.currentTime, set = (p: AudioParam, v: number, tc = 0.08) => p.setTargetAtTime(v, now, tc), e = h.camera.matrixWorld.elements, L = c.listener, cam = h.camera.position;
    if (L.positionX) { set(L.positionX, cam.x, 0.03); set(L.positionY, cam.y, 0.03); set(L.positionZ, cam.z, 0.03); set(L.forwardX, -e[8], 0.03); set(L.forwardY, -e[9], 0.03); set(L.forwardZ, -e[10], 0.03); set(L.upX, e[4], 0.03); set(L.upY, e[5], 0.03); set(L.upZ, e[6], 0.03); }
    else { const old = L as unknown as { setPosition(x: number, y: number, z: number): void; setOrientation(...v: number[]): void }; old.setPosition(cam.x, cam.y, cam.z); old.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]); }
    // Walls dull the outdoors; the open door lets some of it in.
    const [hx, hz] = toHut(cam.x, cam.z), inside = Math.abs(hz) < 4.05 && cam.y > HUT.floor && cam.y < HUT.floor + 3.8 ? smooth(-3.25, -2.2, hx) * smooth(3.1, 2.95, hx) : 0, under = cam.y < -0.05 ? 1 : 0;
    set(this.outF.frequency, under ? 320 : 20000 * Math.pow(0.105, inside), 0.12); set(this.outG.gain, 1 - 0.52 * inside); set(this.inF.frequency, 1500 * Math.pow(13, inside), 0.12); set(this.inG.gain, 0.4 + 0.6 * inside); set(this.wet.gain, 0.16 * inside);

    for (const s of this.shores) {
      const w = sat(h.swell(s.x - 7, s.z * 1.03, 2.4) / 0.105 + 0.12) * 1.25, break_ = w * w;
      s.crashNow += (break_ - s.crashNow) * (1 - Math.exp(-dt * (break_ > s.crashNow ? 5 : 1.1))); s.hissNow += (s.crashNow - s.hissNow) * (1 - Math.exp(-dt * (s.crashNow > s.hissNow ? 2.4 : 0.5)));
      set(s.rumble.gain.gain, 0.24 + 0.75 * w); set(s.crash.gain.gain, 0.05 + 0.6 * s.crashNow); set(s.crash.filter!.frequency, 620 + 1500 * s.crashNow); set(s.hiss.gain.gain, 0.16 + 1.25 * s.hissNow);
    }
    const g = h.gust, l = this.loops, t = now;
    set(l.farL.gain.gain, 0.3 + 0.08 * Math.sin(t * 0.21)); set(l.farR.gain.gain, 0.26 + 0.07 * Math.sin(t * 0.17 + 2));
    set(l.wind.gain.gain, 0.05 + 0.3 * g * g, 0.3); set(l.wind.filter!.frequency, 300 + 520 * g, 0.3); set(l.leaves.gain.gain, 0.02 + 0.32 * g * g, 0.25); set(l.grass.gain.gain, h.grass * (0.004 + 0.045 * g * g), 0.25);
    set(l.lamp.gain.gain, h.lamp * (0.05 + 0.006 * Math.sin(t * 31)) * (1 + 0.2 * Math.sin(t * 7.3)), 0.05); set(l.fire.gain.gain, 0.5 * h.fire); set(l.simmer.gain.gain, 0.32 * h.cooking, 0.6);
    set(l.trill.gain.gain, 0.1 * h.night, 0.5);
    for (const k of this.crickets) { if (cam.distanceTo(k.at) < 2.1) k.hush = 5 + this.r.range(0, 4); k.hush -= dt; k.on = h.night > 0.35 && k.hush < 0 ? 1 : 0; set(k.l.gain.gain, 0.24 * k.on * h.night, k.on ? 0.8 : 0.04); }

    // The boat works against its lines; planks and posts answer.
    if ((this.boatIn -= dt) < 0) {
      this.boatIn = this.r.range(1.8, 6.5);
      const near = P(BOAT.x + this.r.range(-1.6, 1.6), 0.4, BOAT.z + this.r.range(-0.4, 0.5)), q = this.r.next();
      if (q < 0.42) this.play(this.any('creak', 4), near, this.r.range(0.25, 0.5), this.r.range(0.85, 1.12), 2.2); else if (q < 0.62) this.play(this.any('rope', 2), P(...((a) => [a[0], 1.1, a[1]] as [number, number, number])(fromJetty(8.4, 0.65))), 0.3, this.r.range(0.8, 1), 2); else if (q < 0.9) this.play(this.any('slap', 2), near, this.r.range(0.3, 0.6), this.r.range(0.8, 1.1), 2.2); else { const [x, z] = fromJetty(this.r.range(3, 14), 0); this.play(this.any('creak', 4), P(x, 0.8, z), 0.22, this.r.range(0.62, 0.8), 2); }
    }
    if ((this.farGull -= dt) < 0) { this.farGull = this.r.range(9, 26); if (h.night < 0.3) this.play(this.any('gull', 5), P(this.r.range(-90, -30), this.r.range(12, 30), this.r.range(-90, 60)), 0.5, this.r.range(0.9, 1.05), 16); }
    if (h.washing > 0 && g > 0.4 && (this.flapIn -= dt) < 0) { this.flapIn = this.r.range(0.35, 1.6) / g; this.play(this.any('flap', 2), P(this.r.range(5.5, 10.8), 2.6, -4.1), 0.16 + 0.3 * g, this.r.range(0.85, 1.25), 2); }
  }

  /** Volume 0..1; `mute` silences everything smoothly. */
  set(volume: number, mute = this.muted) { this.volume = volume; this.muted = mute; this.fade(); }
  get mute() { return this.muted; }
  private fade() { if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.95 * this.volume, this.ctx.currentTime, 0.5); }

  /** Level per octave from 63 Hz up, in dB, for tests. */
  bands(): number[] { if (!this.meter) return []; const a = new Float32Array(this.meter.frequencyBinCount); this.meter.getFloatFrequencyData(a); const hz = this.ctx!.sampleRate / this.meter.fftSize; return [63, 125, 250, 500, 1000, 2000, 4000, 8000].map((f) => { let s = 0; for (let i = Math.max(1, Math.floor(f / 1.414 / hz)); i <= (f * 1.414) / hz; i++) s += 10 ** (a[i] / 10); return 10 * Math.log10(s + 1e-12); }); }

  /** Loudness now, for tests: RMS and peak of the finished mix. */
  level() { if (!this.meter) return { rms: 0, peak: 0, voices: 0, state: this.ctx?.state ?? 'none' }; const a = new Float32Array(this.meter.fftSize); this.meter.getFloatTimeDomainData(a); let s = 0, p = 0; for (const v of a) { s += v * v; p = Math.max(p, Math.abs(v)); } return { rms: Math.sqrt(s / a.length), peak: p, voices: this.voices, state: this.ctx!.state }; }
}
