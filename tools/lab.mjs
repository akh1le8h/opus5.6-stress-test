// node tools/lab.mjs <test> [out.png] [--webgl] [--size=WxH]
import { ensureServer, openPage, BASE } from './browser.mjs';
const [test, out = '.tmp/lab.png', ...rest] = process.argv.slice(2);
const flags = Object.fromEntries(rest.filter((a) => a.startsWith('--')).map((a) => { const [k, v = '1'] = a.slice(2).split('='); return [k, v]; }));
const [w, h] = (flags.size ?? '1024x1024').split('x').map(Number);
const stop = await ensureServer();
const q = new URLSearchParams({ test, ...(flags.webgl ? { gl: 'webgl' } : {}), ...Object.fromEntries((flags.q ?? '').split(',').filter(Boolean).map((s) => s.split(':'))) });
const { browser, page, errors } = await openPage(`${BASE}dev/lab.html?${q}`, { width: w, height: h });
try {
  await page.waitForFunction(() => window.__done || window.__fail, null, { timeout: Number(flags.timeout ?? 120000) });
  const r = await page.evaluate(() => window.__fail ?? window.__done);
  console.log(typeof r === 'string' ? r : JSON.stringify(r));
  await page.waitForTimeout(200);
  await page.screenshot({ path: out });
} catch (e) { console.log('LAB FAILED', e.message); }
console.log('console problems:', errors.length);
await browser.close();
stop();
process.exit(0);
