import * as THREE from 'three/webgpu';
import type { Renderer } from './pass';

/** Averages GPU time per named section of the frame. Does nothing unless enabled. */
export class Profiler {
  readonly ms: Record<string, number> = {};
  private readonly timer: { begin(): void; end(): Promise<{ delta: number } | null> } | null;

  constructor(renderer: Renderer, enabled: boolean) {
    const T = (THREE as unknown as { GPUTimer: new (r: Renderer) => NonNullable<Profiler['timer']> }).GPUTimer;
    this.timer = enabled ? new T(renderer) : null;
  }

  section(name: string, f: () => void) {
    if (!this.timer) return f();
    this.timer.begin();
    f();
    void this.timer.end().then((r) => {
      if (!r) return;
      this.ms[name] = this.ms[name] === undefined ? r.delta : this.ms[name] * 0.85 + r.delta * 0.15;
    });
  }
}
