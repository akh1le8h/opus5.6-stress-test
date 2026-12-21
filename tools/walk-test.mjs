// Walks through the finished world without drawing it: random wanderers looking for holes, and a scripted tour.
import { ensureServer, openPage, BASE } from './browser.mjs';
const stop = await ensureServer(), { browser, page, errors } = await openPage(`${BASE}?test=1&q=preview`, { width: 320, height: 200 });
await page.waitForFunction(() => document.querySelector('.ready') && !document.querySelector('.ready').hidden, null, { timeout: 120000 });
const res = await page.evaluate(() => {
  const { player: p, cove, pipe } = window.__play, cam = pipe.camera.clone(), yaw0 = 0.06, c = Math.cos(yaw0), s = Math.sin(yaw0);
  const hut = (x, z) => { const dx = x - 8.6, dz = z + 11; return [c * dx - s * dz, s * dx + c * dz]; }, world = (x, z) => [8.6 + c * x + s * z, -11 - s * x + c * z];
  const L = Math.hypot(14.8, 1.4), jet = (a, b) => [-1.4 + (-14.8 / L) * a + (1.4 / L) * b, -10.7 + (1.4 / L) * a + (14.8 / L) * b];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const bad = {}, note = (k, d) => { (bad[k] ??= { n: 0, first: d }).n++; };
  let steps = 0, entered = 0, swam = 0, maxStep = 0; const t0 = performance.now();
  const starts = [[-2, 0], [6, 8], ...[[-4.2, 0.7], [0, 0.4], [-0.6, 3]].map((v) => world(...v)), jet(4, 0), jet(13, 0), [12, -2], [-8, 10], [2.4, -9.4], [3.6, 19]];
  for (let k = 0; k < 260; k++) {
    const [sx, sz] = starts[k % starts.length], dt = k % 3 ? 1 / 30 : 0.1; p.put(sx, sz, rnd() * 6.28);
    let turn = 0, was = hut(p.feet.x, p.feet.z), y = p.feet.y;
    for (let t = 0; t < 26; t += dt) {
      if ((turn -= dt) < 0) { turn = 0.4 + rnd() * 1.6; p.yaw += (rnd() - 0.5) * 3; }
      p.walk(dt, { x: 0, y: 1, up: 0, run: k % 2 === 0, yaw: 0, pitch: 0, zoom: 0 }, cam); steps++;
      const f = p.feet, h = hut(f.x, f.z), at = [f.x, f.y, f.z].map((v) => +v.toFixed(2)).join();
      if (![f.x, f.y, f.z].every(Number.isFinite)) { note('not a number', at); break; }
      const inn = (q) => Math.abs(q[0]) < 3.05 && Math.abs(q[1]) < 4.05, low = f.y > 1.2;
      if (inn(h) !== inn(was) && low) { const door = Math.abs(h[0] + 3.05) < 0.5 && h[1] > 0.3 && h[1] < 1.2; if (inn(h)) entered++; if (!door) note('through a wall', `${at} hut ${h.map((v) => v.toFixed(2))}`); }
      if (inn(h) && !low) note('under the floor', at);
      const g = cove.ground.at(f.x, f.z); if (f.y < g - 0.12) note('below the ground', at);
      if (f.y - g > 0.06 && f.y < g + 0.5 && Math.abs(f.y - y) < 1e-4 && cove.floor.at(f.x, f.z, f.y, 0.1) < f.y - 0.1 && cove.tide(f.x, f.z) < g) note('floating', at);
      if (cove.tide(f.x, f.z) - g > 1.4) swam++;
      if (f.y - y > 0.45) note('sudden rise', `${at} from ${y.toFixed(2)} dt ${dt.toFixed(2)} hut ${h.map((v) => v.toFixed(2))} rock ${cove.floor.rock(f.x, f.z).toFixed(2)} tide ${cove.tide(f.x, f.z).toFixed(2)}`);
      maxStep = Math.max(maxStep, f.y - y); y = f.y; was = h;
    }
  }
  // The tour: each leg must be walked in reasonable time.
  const legs = [['to the steps', world(-6.6, 0.76)], ['onto the porch', world(-4.4, 0.74)], ['through the door', world(-2.2, 0.72)], ['to the bed', world(0.9, 2.3)], ['to the stove', world(1.0, -2.2)], ['back to the door', world(-2.2, 0.72)], ['out', world(-4.3, 0.74)], ['down the steps', world(-6.8, 0.76)], ['to the jetty', jet(-1, 0)], ['to its end', jet(14.2, 0)], ['back to the ladder', jet(9.8, 0.2)], ['into the water', jet(9.8, 1.25)], ['up the ladder', jet(9.8, 0)], ['ashore', jet(-1.2, 0)], ['to the old tree', [1.8, 14.6]], ['up the bank', [9, 12]], ['to the washing', [8, -4.7]]];
  const tour = []; p.put(-1, -7, 0);
  for (const [name, [x, z]] of legs) {
    let t = 0; const y0 = p.feet.y;
    for (; t < 40; t += 1 / 30) { const dx = x - p.feet.x, dz = z - p.feet.z; if (Math.hypot(dx, dz) < 0.35) break; p.yaw = Math.atan2(-dx, -dz); p.walk(1 / 30, { x: 0, y: 1, up: 0, run: false, yaw: 0, pitch: 0, zoom: 0 }, cam); }
    tour.push(`${t < 40 ? 'ok  ' : 'STUCK'} ${name.padEnd(20)} ${t.toFixed(1)} s  height ${y0.toFixed(2)} -> ${p.feet.y.toFixed(2)}${t < 40 ? '' : ` at ${p.feet.x.toFixed(2)},${p.feet.z.toFixed(2)}`}`);
  }
  return { steps, entered, swamSteps: swam, highestRisePerStep: +maxStep.toFixed(2), bad, trunkSlices: cove.solids.slices, ms: Math.round(performance.now() - t0), tour };
});
const { tour, bad, ...rest } = res; console.log(JSON.stringify(rest)); console.log('faults:', Object.keys(bad).length ? JSON.stringify(bad, null, 1) : 'none'); console.log(tour.join('\n'));
console.log('console problems:', errors.length); await browser.close(); stop(); process.exit(0);
