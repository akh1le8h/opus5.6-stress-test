// Starts the sound at several places and hours and prints how loud the mix is there: node tools/listen.mjs
import { ensureServer, openPage, BASE } from './browser.mjs';
const stop = await ensureServer(), { browser, page, errors } = await openPage(`${BASE}?bench=1&q=preview`, { width: 480, height: 270 });
await page.waitForFunction(() => window.__drift?.ready || window.__driftError, null, { timeout: 120000 });
for (const [name, v] of [['at the waterline, golden hour', [-3.6, 1.6, 1, -8, 1, 0, 18.3, 50]], ['on the bank, golden hour', [10, 3.2, 6, 0, 1, 0, 18.3, 50]], ['inside, she cooks', [9.4, 3.3, -12.6, 10, 2.5, -14, 16.5, 50]], ['inside by lamplight', [7.4, 3.2, -12.4, 6.6, 2.7, -13.1, 21.3, 50]], ['grass at night', [9, 3.1, 3, 5, 2, -10, 22.8, 50]], ['jetty end', [-12.6, 2.5, -9.4, -12.6, 0.5, -7, 15.6, 50]]]) {
  await page.evaluate((c) => { window.__drift.look(c); return window.__drift.frames(20); }, v);
  console.log(name.padEnd(32), JSON.stringify(await page.evaluate(() => window.__drift.sound())));
}
console.log('console problems:', errors.length); await browser.close(); stop(); process.exit(0);
