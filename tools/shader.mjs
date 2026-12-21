// node tools/shader.mjs <material> : writes the generated shader code to .tmp/<material>.wgsl
import { writeFileSync } from 'node:fs';
import { ensureServer, openPage, BASE } from './browser.mjs';
const name = process.argv[2] ?? 'terrain';
const stop = await ensureServer();
const { browser, page } = await openPage(`${BASE}?bench=1`, { width: 320, height: 200 });
await page.waitForFunction(() => window.__drift?.ready, null, { timeout: 90000 });
const s = await page.evaluate((n) => window.__drift.shader(n), name);
writeFileSync(`.tmp/${name}.wgsl`, `// ---- vertex\n${s.vertexShader}\n// ---- fragment\n${s.fragmentShader}`);
console.log('written', s.vertexShader.length, s.fragmentShader.length);
await browser.close(); stop(); process.exit(0);
