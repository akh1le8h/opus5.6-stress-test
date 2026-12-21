// Keyboard, mouse and touch turned into one set of wishes: move, look, rise, run.
export interface Wishes { /** right, forward: -1..1 */ x: number; y: number; /** up, for the free camera */ up: number; run: boolean; /** radians since last asked */ yaw: number; pitch: number; zoom: number }

const MOVE: Record<string, [number, number]> = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const MOUSE = 0.0021, TOUCH = 0.0056, STICK = 56;

export class Input {
  readonly touch = matchMedia('(pointer: coarse)').matches;
  /** Off while a menu is open. */
  on = false;
  private readonly down = new Set<string>();
  private yaw = 0; private pitch = 0; private zoom = 0;
  private stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  private looker: { id: number; x: number; y: number } | null = null;
  private dragging = false;
  private readonly ring: HTMLElement;
  private readonly knob: HTMLElement;
  onKey: ((code: string) => void) | null = null;
  /** The browser released the mouse, usually because Esc was pressed. */
  onRelease: (() => void) | null = null;
  onTap: (() => void) | null = null;

  constructor(private readonly view: HTMLElement, layer: HTMLElement) {
    this.ring = document.createElement('div'); this.ring.className = 'stick'; this.ring.hidden = true; this.ring.setAttribute('aria-hidden', 'true');
    this.knob = document.createElement('div'); this.ring.append(this.knob); layer.append(this.ring);
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const field = e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement;
      if (!e.repeat && !(field && (e.code === 'Space' || e.code === 'Enter'))) this.onKey?.(e.code);
      if (!this.on) return;
      this.down.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('pointerlockchange', () => { if (!this.locked) { this.clear(); this.onRelease?.(); } });
    window.addEventListener('mousemove', (e) => { if (this.on && (this.locked || this.dragging)) { this.yaw -= e.movementX * MOUSE; this.pitch -= e.movementY * MOUSE; } });
    view.addEventListener('wheel', (e) => { e.preventDefault(); if (this.on) this.zoom += Math.sign(e.deltaY); }, { passive: false });
    view.addEventListener('contextmenu', (e) => e.preventDefault());

    view.addEventListener('pointerdown', (e) => {
      if (!this.on) return;
      if (e.pointerType !== 'touch') { if (!this.locked) { this.dragging = true; this.lock(); } return; }
      view.setPointerCapture(e.pointerId);
      if (!this.stick && e.clientX < innerWidth * 0.45 && e.clientY > innerHeight * 0.3) {
        this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
        this.ring.hidden = false; this.ring.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`; this.knob.style.transform = '';
      } else if (!this.looker) { this.looker = { id: e.pointerId, x: e.clientX, y: e.clientY }; this.onTap?.(); }
    });
    view.addEventListener('pointermove', (e) => {
      const s = this.stick, l = this.looker;
      if (s?.id === e.pointerId) {
        const dx = e.clientX - s.x, dy = e.clientY - s.y, k = Math.min(1, STICK / Math.max(Math.hypot(dx, dy), 1e-3));
        s.dx = (dx * k) / STICK; s.dy = (dy * k) / STICK; this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      } else if (l?.id === e.pointerId) { this.yaw -= (e.clientX - l.x) * TOUCH; this.pitch -= (e.clientY - l.y) * TOUCH; l.x = e.clientX; l.y = e.clientY; }
    });
    const up = (e: PointerEvent) => { this.dragging = false; if (this.stick?.id === e.pointerId) { this.stick = null; this.ring.hidden = true; } if (this.looker?.id === e.pointerId) this.looker = null; };
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }

  get locked() { return document.pointerLockElement === this.view; }

  /** Asks for the mouse; quietly falls back to dragging where that is not allowed. */
  lock() {
    if (this.touch || this.locked || !this.view.requestPointerLock) return;
    try { (this.view.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* dragging still works */ }
  }
  release() { if (this.locked) document.exitPointerLock(); this.clear(); }
  private clear() { this.down.clear(); this.dragging = false; this.stick = null; this.looker = null; this.ring.hidden = true; }

  /** Reads and resets what has been asked since the last frame. */
  take(): Wishes {
    let x = 0, y = 0;
    if (this.on) for (const k of this.down) { const m = MOVE[k]; if (m) { x += m[0]; y += m[1]; } }
    const s = this.on ? this.stick : null, pushed = s ? Math.hypot(s.dx, s.dy) : 0;
    if (s && pushed > 0.12) { x += s.dx; y -= s.dy; }
    const l = Math.max(1, Math.hypot(x, y)), has = (...c: string[]) => this.on && c.some((k) => this.down.has(k));
    const w: Wishes = { x: x / l, y: y / l, up: (has('KeyE', 'Space') ? 1 : 0) - (has('KeyQ', 'KeyC') ? 1 : 0), run: has('ShiftLeft', 'ShiftRight') || pushed > 0.97, yaw: this.yaw, pitch: this.pitch, zoom: this.zoom };
    this.yaw = this.pitch = this.zoom = 0;
    return w;
  }
}
