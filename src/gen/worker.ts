// Generic generator worker: runs one named job at a time.
import { jobs } from './jobs';

self.onmessage = async (e: MessageEvent<{ id: number; name: keyof typeof jobs; args: never }>) => {
  const { id, name, args } = e.data;
  try {
    const out = await jobs[name](args);
    postMessage({ id, out }, { transfer: transferables(out) });
  } catch (err) {
    postMessage({ id, error: `${name}: ${(err as Error).stack}` });
  }
};

function transferables(v: unknown, found = new Set<Transferable>()): Transferable[] {
  if (ArrayBuffer.isView(v)) found.add(v.buffer as ArrayBuffer);
  else if (Array.isArray(v)) v.forEach((x) => transferables(x, found));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => transferables(x, found));
  return [...found];
}
