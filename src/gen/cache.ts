// Remembers generated data between visits. The key contains a hash of the generator source, so a
// changed generator never meets stale data. Everything still works when storage is unavailable.
import hashes from 'virtual:generator-hash';

const DB = 'drift', STORE = 'gen';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => q.result.createObjectStore(STORE);
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
const wrap = <T>(q: IDBRequest<T>) => new Promise<T>((res, rej) => { q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });

export async function cached<T>(name: keyof typeof hashes, variant: string, make: () => Promise<T>): Promise<T> {
  const key = `${name}:${variant}:${hashes[name]}`;
  let db: IDBDatabase | null = null;
  try {
    db = await open();
    const hit = await wrap(db.transaction(STORE).objectStore(STORE).get(key));
    if (hit !== undefined) { db.close(); return hit as T; }
  } catch { /* private mode or blocked storage: just generate */ }
  const v = await make();
  if (db) {
    try {
      const s = db.transaction(STORE, 'readwrite').objectStore(STORE);
      // Drop older versions of the same item.
      for (const k of await wrap(s.getAllKeys())) if (String(k).startsWith(`${name}:${variant}:`)) s.delete(k);
      await wrap(s.put(v, key));
    } catch { /* quota: skip */ }
    db.close();
  }
  return v;
}
