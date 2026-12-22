// Everything on top of the picture: the page you arrive on, the day's scale with its switches, and a few slips of paper.
import { chart } from './chart';
import { chronicle } from '../life/chronicle';

export interface Choices { flow: boolean; sound: boolean; quality: 'full' | 'preview' }
export interface Hooks { enter(): void; hour(h: number): void; flow(on: boolean): void; sound(on: boolean): void; quality(q: 'full' | 'preview'): void; photo(on: boolean): void; close(): void; open(): void; save(): void }

const RISE = 12 - (Math.acos(-Math.tan((42 * Math.PI) / 180) * Math.tan((17 * Math.PI) / 180)) * 12) / Math.PI, SET = 24 - RISE;
/** Sine of the sun's height at an hour. */
const sun = (h: number) => Math.sin((42 * Math.PI) / 180) * Math.sin((17 * Math.PI) / 180) + Math.cos((42 * Math.PI) / 180) * Math.cos((17 * Math.PI) / 180) * Math.cos(((h - 12) * Math.PI) / 12);
/** Where that puts it on the drawn scale: full height by day, flattened under the horizon by night. */
const drawn = (h: number) => { const v = sun(h); return 56 - (v > 0 ? v * 50 : v * 20); };
export const clock = (h: number) => { const m = Math.floor((((h % 24) + 24) % 24) * 60 + 1e-6); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const REPO = 'https://github.com/akh1le8h/opus5.6-stress-test-20261222';
/** Android browsers keep their bars on screen unless asked; iPhones offer no full screen for pages. */
const CAN_FILL = /Android/i.test(navigator.userAgent) && document.fullscreenEnabled;
const el = <T extends HTMLElement>(html: string): T => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as T; };

export class Interface {
  private readonly title: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly slip: HTMLElement;
  private readonly tap: HTMLButtonElement;
  private readonly range: HTMLInputElement;
  private readonly scale: HTMLElement;
  private hour = 18;
  private slipTimer = 0;
  private photo = false;

  constructor(private readonly root: HTMLElement, on: Hooks, private readonly touch: boolean, now: Choices) {
    const keys = touch
      ? `<dl><dt>Left thumb</dt><dd>walk</dd><dt>Right thumb</dt><dd>look around</dd></dl>`
      : `<dl><dt>W A S D</dt><dd>walk, wade, swim</dd><dt>Mouse</dt><dd>look around</dd><dt>Shift</dt><dd>go faster</dd><dt>Esc</dt><dd>time of day and settings</dd><dt>P</dt><dd>photo mode</dd></dl>`;
    const detail = (name: string) => `<fieldset class="detail"><legend>Detail</legend><label><input type="radio" name="${name}" value="full"${now.quality === 'full' ? ' checked' : ''}> Full</label><label><input type="radio" name="${name}" value="preview"${now.quality === 'preview' ? ' checked' : ''}> Preview <span>for weaker machines</span></label></fieldset>`;
    this.title = el(`<main class="title">
      <div class="page"><h1>Drift</h1><p class="lede">A cove, a fisherman's hut, and the old couple who live there. Walk about, or stay in one place and let the evening come.</p>
        <div class="wait"><div class="bar" role="progressbar" aria-label="Building the cove" aria-valuemin="0" aria-valuemax="100"><i></i></div><p class="stage" aria-live="polite">Unrolling the chart</p></div>
        <div class="ready" hidden><button class="go" type="button">Step ashore</button></div>
        ${keys}${detail('detail-title')}
        <div class="more">${CAN_FILL ? '<button class="fill" type="button">Full screen</button>' : ''}<a href="${REPO}" target="_blank" rel="noopener">Source on GitHub</a></div></div>
      <div class="map">${chart()}</div></main>`);
    this.menu = el(`<section class="menu" aria-label="Time of day and settings" hidden>
      <div class="head"><output class="clock">18:00</output><p class="doing"></p></div>
      <div class="scale"><div class="ruled"></div><input type="range" min="0" max="1439" step="1" aria-label="Time of day"></div>
      <div class="row"><label><input type="checkbox" class="flow"${now.flow ? ' checked' : ''}> Let time pass</label><label><input type="checkbox" class="sound"${now.sound ? ' checked' : ''}> Sound</label>${detail('detail-menu')}
        <button type="button" class="photo">Photo mode</button><button type="button" class="go">Walk on</button></div></section>`);
    this.slip = el(`<div class="slip" role="status" hidden></div>`);
    this.tap = el<HTMLButtonElement>(`<button class="corner" type="button" aria-label="Time of day and settings" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 15.5h18M5 15.5v3M12 15.5v4M19 15.5v3M4.5 13C8 5 16 5 19.5 13"/></svg></button>`);
    root.append(this.title, this.menu, this.slip, this.tap);

    this.range = this.menu.querySelector('input[type=range]')!; this.scale = this.menu.querySelector('.scale')!;
    this.title.querySelector<HTMLButtonElement>('.go')!.onclick = () => on.enter();
    const fill = this.title.querySelector<HTMLButtonElement>('.fill');
    if (fill) {
      fill.onclick = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' })).catch(() => this.note('This browser did not allow full screen.', 4));
      document.addEventListener('fullscreenchange', () => { fill.textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; });
    }
    this.menu.querySelector<HTMLButtonElement>('.go')!.onclick = () => on.close();
    this.menu.querySelector<HTMLButtonElement>('.photo')!.onclick = () => on.photo(true);
    this.tap.onclick = () => (this.photo ? on.photo(false) : on.open());
    this.range.oninput = () => { this.time(Number(this.range.value) / 60); on.hour(this.hour); };
    this.menu.querySelector<HTMLInputElement>('.flow')!.onchange = (e) => on.flow((e.target as HTMLInputElement).checked);
    this.menu.querySelector<HTMLInputElement>('.sound')!.onchange = (e) => on.sound((e.target as HTMLInputElement).checked);
    root.querySelectorAll<HTMLInputElement>('.detail input').forEach((r) => (r.onchange = () => on.quality(r.value as 'full' | 'preview')));
    new ResizeObserver(() => this.rule()).observe(this.scale);
  }

  /** Loading: fraction and what is being made. */
  progress(label: string, f: number) {
    this.title.querySelector('.stage')!.textContent = label;
    const bar = this.title.querySelector<HTMLElement>('.bar')!; bar.style.setProperty('--done', String(f)); bar.setAttribute('aria-valuenow', String(Math.round(f * 100)));
    this.title.querySelectorAll<SVGGElement>('.chart g').forEach((g) => { if (Number(g.dataset.at) <= f) g.classList.add('in'); });
  }
  /** Everything is built: the chart gives way to the cove itself. */
  ready() { this.progress('Ready', 1); this.title.classList.add('built'); this.title.querySelector<HTMLElement>('.wait')!.hidden = true; const r = this.title.querySelector<HTMLElement>('.ready')!; r.hidden = false; r.querySelector('button')!.focus({ preventScroll: true }); }
  failed(why: string, help: string) { const w = this.title.querySelector<HTMLElement>('.wait')!; w.replaceChildren(el(`<p class="fault" role="alert"><strong></strong><br><span></span></p>`)); w.querySelector('strong')!.textContent = why; w.querySelector('span')!.textContent = help; }

  enter() {
    this.title.classList.add('gone'); this.title.inert = true; setTimeout(() => (this.title.hidden = true), 320);
    if (this.touch) { this.tap.hidden = false; this.note('Left thumb walks, right thumb looks around.', 6); } else this.note('W A S D to walk, mouse to look. Esc for the time of day.', 7);
  }

  menuOpen(open: boolean) {
    this.menu.hidden = !open; this.tap.hidden = open || !this.touch || !this.title.hidden && !this.title.inert;
    if (open) { this.hideNote(); this.rule(); this.range.focus({ preventScroll: true }); this.range.classList.add('quiet'); }
  }

  photoMode(on: boolean) {
    this.photo = on; this.menu.hidden = true; this.root.classList.toggle('photo', on);
    this.tap.hidden = on ? true : !this.touch;
    if (on) this.note(this.touch ? 'Left thumb moves, right thumb aims. Tap the corner to come back.' : 'W A S D and Q E to move, wheel to zoom, Enter saves the picture, P to come back.', 5); else this.hideNote();
    if (on && this.touch) { this.tap.hidden = false; this.tap.classList.add('faint'); } else this.tap.classList.remove('faint');
  }

  /** A line on a slip of paper that goes away by itself. */
  note(text: string, seconds: number, action?: { label: string; run: () => void }) {
    this.slip.replaceChildren(el(`<p></p>`)); this.slip.firstElementChild!.textContent = text;
    if (action) { const b = el<HTMLButtonElement>('<button type="button"></button>'); b.textContent = action.label; b.onclick = () => { this.hideNote(); action.run(); }; const x = el<HTMLButtonElement>('<button type="button">Keep going</button>'); x.onclick = () => this.hideNote(); this.slip.append(b, x); }
    this.slip.hidden = false; clearTimeout(this.slipTimer); this.slipTimer = window.setTimeout(() => this.hideNote(), seconds * 1000);
  }
  hideNote() { clearTimeout(this.slipTimer); this.slip.hidden = true; }

  /** Shows an hour on the clock and the scale. */
  time(h: number) {
    this.hour = h;
    if (this.menu.hidden) return;
    const m = Math.floor(h * 60 + 1e-6), what = chronicle(h);
    this.menu.querySelector('.clock')!.textContent = clock(h); this.menu.querySelector('.doing')!.textContent = what;
    if (document.activeElement !== this.range || Number(this.range.value) !== m) this.range.value = String(m);
    this.range.setAttribute('aria-valuetext', `${clock(h)}. ${what}`);
    this.scale.style.setProperty('--at', String(h / 24)); this.scale.style.setProperty('--y', `${drawn(h).toFixed(1)}px`);
  }
  night(dark: boolean) { this.root.dataset.light = dark ? 'night' : 'day'; }

  /** Draws the day: the sun's path over a ruled horizon, hours below it. */
  private rule() {
    const w = Math.round(this.scale.clientWidth), box = this.scale.querySelector('.ruled')!;
    if (!w || box.getAttribute('data-w') === String(w)) { this.time(this.hour); return; }
    box.setAttribute('data-w', String(w));
    const Y = 56, x = (h: number) => (h / 24) * w, every = w < 520 ? 6 : 3;
    let line = '', ticks = '', text = '';
    for (let i = 0; i <= 96; i++) { const h = i / 4; line += `${i ? 'L' : 'M'}${x(h).toFixed(1)} ${drawn(h).toFixed(1)}`; }
    for (let h = 0; h <= 24; h++) { const big = h % every === 0; ticks += `M${x(h).toFixed(1)} ${Y}v${big ? 12 : 6}`; if (big) text += `<text x="${x(h).toFixed(1)}" y="${Y + 29}" text-anchor="${h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}">${String(h).padStart(2, '0')}</text>`; }
    for (const [h, name, a] of [[RISE, 'Sunrise', 'end'], [SET, 'Sunset', 'start']] as const) text += `<text class="event" x="${(x(h) + (a === 'end' ? -8 : 8)).toFixed(1)}" y="${Y - 8}" text-anchor="${a}">${w < 520 ? '' : `${name} `}${clock(h)}</text>`;
    box.innerHTML = `<svg width="${w}" height="88" viewBox="0 0 ${w} 88" aria-hidden="true"><path class="path" d="${line}"/><path class="tick" d="M0 ${Y}H${w}${ticks}"/>${text}</svg><span class="hand"></span><span class="ball"></span>`;
    this.time(this.hour);
  }
}
