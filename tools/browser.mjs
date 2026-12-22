// Shared Playwright setup: installed Chrome, headless, hardware GPU.
// Chrome picks the integrated GPU on dual-GPU laptops, so the discrete one is forced for the tests.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import http from 'node:http';

export const PORT = Number(process.env.PORT ?? 5188);
export const BASE = `http://localhost:${PORT}/`;

const alive = (url) => new Promise((res) => {
  const q = http.get(url, (r) => { r.resume(); res(true); });
  q.on('error', () => res(false));
  q.setTimeout(1500, () => { q.destroy(); res(false); });
});

/** Starts the Vite dev server unless one is already listening. Returns a stop function. */
export async function ensureServer() {
  if (await alive(BASE)) return () => {};
  const p = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await alive(BASE)) return () => p.kill();
    await new Promise((r) => setTimeout(r, 150));
  }
  p.kill();
  throw new Error('dev server did not start');
}

export async function openPage(url, { width = 1280, height = 720, dpr = 1, mobile = false, quiet = false, profile = 'main' } = {}) {
  // A persistent profile keeps the generated-asset cache, so repeat runs load in a moment.
  const ctx = await chromium.launchPersistentContext(`.tmp/profile-${profile}`, {
    channel: 'chrome',
    headless: true,
    viewport: { width, height }, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile,
    args: ['--force-high-performance-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--enable-precise-memory-info'],
  });
  const page = ctx.pages()[0] ?? await ctx.newPage();
  const errors = [], seen = new Map();
  page.on('console', (m) => {
    const t = m.type();
    const text = m.text();
    if (t === 'error' || t === 'warning') errors.push(`[${t}] ${text}`);
    const n = (seen.get(text) ?? 0) + 1;
    seen.set(text, n);
    if (!quiet && t !== 'debug' && n === 1 && seen.size < 6) console.log(`  ${t}: ${text.slice(0, 700)}`);
  });
  page.on('pageerror', (e) => { errors.push(`[pageerror] ${e.message}`); console.log('  PAGEERROR', e.stack?.slice(0, 1500)); });
  page.on('crash', () => { errors.push('[crash]'); console.log('  PAGE CRASHED'); });
  await page.goto(url);
  return { browser: ctx, page, errors };
}
