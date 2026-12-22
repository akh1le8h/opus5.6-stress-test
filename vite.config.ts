import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Source files each cached item depends on. */
const BASE = ['src/world/math.ts', 'src/world/layout.ts'];
const HEIGHT = [...BASE, 'src/world/heightfield.ts'];
const DEPS: Record<string, string[]> = {
  height: HEIGHT,
  rocks: [...BASE, 'src/world/rockgen.ts', 'src/world/mesher.ts'],
  trees: [...HEIGHT, 'src/world/treegen.ts'],
  people: ['src/world/math.ts', 'src/world/mesher.ts', 'src/life/peoplegen.ts'],
  sounds: ['src/world/math.ts', 'src/audio/render.ts'],
  cat: ['src/world/math.ts', 'src/world/mesher.ts', 'src/life/catgen.ts'],
};

function generatorHash(): Plugin {
  const id = 'virtual:generator-hash', rid = '\0' + id;
  return {
    name: 'generator-hash',
    resolveId: (s) => (s === id ? rid : undefined),
    load(s) {
      if (s !== rid) return;
      const out: Record<string, string> = {};
      for (const [name, files] of Object.entries(DEPS)) {
        const h = createHash('sha256');
        for (const f of files) {
          const p = resolve(f);
          try { h.update(readFileSync(p)); this.addWatchFile(p); } catch { h.update(f); }
        }
        out[name] = h.digest('hex').slice(0, 12);
      }
      return `export default ${JSON.stringify(out)}`;
    },
  };
}

export default defineConfig({
  // Relative URLs, so dist/ works from any folder of a static host.
  base: './',
  plugins: [generatorHash()],
  // Browser profiles and pictures land in these folders; a change there must not reload the page.
  server: { port: 5188, strictPort: true, watch: { ignored: ['**/.tmp/**', '**/dist/**', '**/shots/**'] } },
  preview: { port: 5189, strictPort: true },
  worker: { format: 'es' },
  build: { target: 'es2023', chunkSizeWarningLimit: 2500 },
});
