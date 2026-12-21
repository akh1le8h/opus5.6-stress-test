import type { Jobs } from './jobs';

interface Task { id: number; msg: unknown; transfer: Transferable[]; res: (v: never) => void; rej: (e: Error) => void }

/** Runs generator jobs on as many workers as the machine can spare. */
export class Pool {
  private readonly idle: Worker[] = [];
  private readonly queue: Task[] = [];
  private readonly running = new Map<Worker, Task>();
  private made = 0;
  private next = 1;
  private readonly size = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2));

  run<K extends keyof Jobs>(name: K, args: Parameters<Jobs[K]>[0], transfer: Transferable[] = []): Promise<Awaited<ReturnType<Jobs[K]>>> {
    return new Promise((res, rej) => {
      const id = this.next++;
      this.queue.push({ id, msg: { id, name, args }, transfer, res: res as never, rej });
      this.pump();
    });
  }

  get width() { return this.size; }

  private pump() {
    while (this.queue.length) {
      let w = this.idle.pop();
      if (!w) {
        if (this.made >= this.size) return;
        w = this.spawn();
      }
      const t = this.queue.shift()!;
      this.running.set(w, t);
      w.postMessage(t.msg, t.transfer);
    }
  }

  private spawn(): Worker {
    this.made++;
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    const settle = (f: (t: Task) => void) => {
      const t = this.running.get(w);
      this.running.delete(w);
      this.idle.push(w);
      if (t) f(t);
      this.pump();
    };
    w.onmessage = (e) => settle((t) => (e.data.error ? t.rej(new Error(e.data.error)) : t.res(e.data.out as never)));
    w.onerror = (e) => settle((t) => t.rej(new Error(e.message || 'worker failed to start')));
    return w;
  }

  dispose() {
    this.idle.forEach((w) => w.terminate());
    this.idle.length = 0;
    this.made = this.running.size;
  }
}
