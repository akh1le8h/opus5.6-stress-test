// Opens the real page the way a visitor would and photographs the interface: node tools/play.mjs [--phone] [--q=preview] [--out=dir]
import { mkdirSync } from 'node:fs';
import { ensureServer, openPage, BASE } from './browser.mjs';
const has = (k) => process.argv.includes(`--${k}`), val = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const phone = has('phone'), out = val('out', '.tmp/play'), size = phone ? { width: 390, height: 844 } : { width: 1440, height: 810 };
mkdirSync(out, { recursive: true });
const stop = await ensureServer(), { browser, page, errors } = await openPage(`${BASE}?test=1&q=${val('q', phone ? 'preview' : 'full')}`, { ...size, mobile: phone, profile: val('profile', 'main') });
const shot = (n) => page.screenshot({ path: `${out}/${phone ? 'phone-' : ''}${n}.png` }), wait = (ms) => page.waitForTimeout(ms);
try {
  await page.waitForFunction(() => Number(document.querySelector('.bar')?.getAttribute('aria-valuenow')) >= 45 || window.__driftError, null, { timeout: 90000 }); await shot('1-loading');
  await page.waitForFunction(() => document.querySelector('.ready') && !document.querySelector('.ready').hidden, null, { timeout: 90000 }); await wait(1200); await shot('2-ready');
  await page.click('.go'); await wait(1500); await shot('3-walk');
  if (phone) {
    await page.click('.corner'); await wait(900); await shot('4-menu');
  } else {
    await page.keyboard.down('KeyW'); await wait(1500); await page.keyboard.up('KeyW');
    await page.keyboard.press('Escape'); await wait(700); await shot('4-menu');
    await page.locator('.scale input').fill('1285'); await wait(1600); await shot('5-menu-night');
    await page.click('.menu .go'); await wait(400); await page.keyboard.press('KeyP'); await wait(900); await shot('6-photo');
  }
  console.log('state', await page.evaluate(() => ({ mode: window.__play.mode, feet: window.__play.player.feet.toArray().map((v) => +v.toFixed(2)), hour: +window.__play.cove.hour.toFixed(2) })));
} catch (e) { console.log('PLAY FAILED', e.message.slice(0, 400)); await shot('failed'); }
console.log('console problems:', errors.length, errors.slice(0, 3)); await browser.close(); stop(); process.exit(0);
