import * as THREE from 'three/webgpu';
import { createRenderer, findAdapter } from './gfx/renderer';
import { Pipeline } from './gfx/pipeline';
import { U } from './gfx/frame';
import { FULL, PREVIEW } from './app/quality';
import { SPOTS } from './app/spots';
import { Input } from './app/input';
import { Player } from './app/player';
import { Interface } from './app/ui';
import { Cove } from './world/cove';
import { installBench } from './app/bench';

const params = new URLSearchParams(location.search), bench = params.has('bench');
/** Hours that pass per second when time is let go: a day in an hour. */
const FLOW = 1 / 150;

interface Kept { quality?: 'full' | 'preview'; flow?: boolean; sound?: boolean; at?: number[]; hour?: number; resume?: boolean }
const kept: Kept = (() => { try { return JSON.parse(sessionStorage.getItem('drift') ?? '{}') as Kept; } catch { return {}; } })();
const keep = (k: Kept) => { Object.assign(kept, k); try { sessionStorage.setItem('drift', JSON.stringify(kept)); } catch { /* private mode: nothing is remembered */ } };

async function boot() {
  const canvas = document.getElementById('view') as HTMLCanvasElement, layer = document.getElementById('ui')!;
  const input = new Input(canvas, layer);
  const adapter = params.get('gl') === 'webgl' ? null : await findAdapter();
  // Phones and browsers without WebGPU start light; anyone can switch.
  const wanted = (params.get('q') as 'full' | 'preview' | null) ?? kept.quality ?? (input.touch || !adapter ? 'preview' : 'full');
  let mode: 'title' | 'walk' | 'menu' | 'photo' = 'title', flow = kept.flow ?? true, sound = kept.sound ?? true, shoot = false;
  let cove: Cove | null = null, player: Player | null = null;

  const go = (m: typeof mode) => {
    const was = mode; mode = m; input.on = m === 'walk' || m === 'photo';
    if (!cove || !player) return;
    if (m === 'photo') { player.takeOff(); ui.photoMode(true); input.lock(); }
    else if (was === 'photo') ui.photoMode(false);
    ui.menuOpen(m === 'menu');
    if (m === 'walk') { canvas.focus({ preventScroll: true }); if (was !== 'title' || !input.touch) input.lock(); } else if (m === 'menu') input.release();
  };
  const switchTo = (q: 'full' | 'preview') => {
    // Buffers, meshes and textures all differ between the two, so the page starts again where you stood.
    if (player) keep({ at: [player.feet.x, player.feet.y, player.feet.z, player.yaw, player.pitch], hour: cove!.hour, resume: mode !== 'title' });
    keep({ quality: q }); const u = new URL(location.href); u.searchParams.delete('q'); location.replace(u);
  };
  const ui = new Interface(layer, {
    enter: () => { if (sound) void cove?.sound.start(); ui.enter(); go('walk'); },
    hour: (h) => { if (cove) cove.hour = h; }, flow: (on) => { flow = on; keep({ flow }); },
    sound: (on) => { sound = on; keep({ sound }); if (on) void cove?.sound.start(); cove?.sound.set(1, !on); },
    quality: (q) => { if (q !== wanted) switchTo(q); }, photo: (on) => go(on ? 'photo' : 'walk'), close: () => go('walk'), open: () => go('menu'), save: () => (shoot = true),
  }, input.touch, { flow, sound, quality: wanted });
  if (bench) layer.hidden = true;
  input.onKey = (k) => {
    if (mode === 'title') return;
    if (k === 'KeyP') go(mode === 'photo' ? 'walk' : 'photo');
    else if (k === 'Escape') go(mode === 'walk' ? 'menu' : 'walk');
    else if (k === 'Enter' && mode === 'photo') shoot = true;
    else if (k === 'KeyM') { sound = !sound; keep({ sound }); if (sound) void cove?.sound.start(); cove?.sound.set(1, !sound); layer.querySelector<HTMLInputElement>('.sound')!.checked = sound; }
  };
  input.onRelease = () => { if (mode === 'walk') go('menu'); else if (mode === 'photo') go('walk'); };

  let made: Awaited<ReturnType<typeof createRenderer>>;
  try { made = await createRenderer(canvas, { forceWebGL: !adapter, adapter }); } catch (e) {
    console.info('No graphics', e);
    ui.failed('This browser could not start 3D graphics.', 'Drift needs WebGPU or WebGL 2. Try a current Chrome, Edge, Firefox or Safari, and check that hardware acceleration is switched on.');
    window.__driftError = String(e); return;
  }
  const { renderer, info } = made, quality = wanted === 'preview' ? PREVIEW : FULL;
  const pipe = new Pipeline(renderer, quality, bench);
  let failing = false;
  try {
    cove = await Cove.create(renderer, pipe, quality, (label, f) => { ui.progress(label, f); return new Promise((res) => setTimeout(res)); });
  } catch (e) { failing = true; ui.failed('The cove could not be built.', 'The graphics card ran out of room or lost its connection. Close other tabs that use 3D, then reload, or choose Preview below.'); throw e; }
  const C = cove;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = innerWidth * dpr, h = innerHeight * dpr;
    renderer.setPixelRatio(1);
    renderer.setSize(Math.round(w), Math.round(h), false);
    const k = quality.scale * Math.min(1, Math.sqrt(quality.maxPixels / (w * h * quality.scale ** 2)));
    w = Math.max(2, Math.round((w * k) / 2) * 2); h = Math.max(2, Math.round((h * k) / 2) * 2);
    pipe.setSize(w, h);
    pipe.post.outRes.value.set(innerWidth * dpr, innerHeight * dpr);
    // Upright phones need a taller view to feel as wide.
    if (player) player.fov = innerWidth < innerHeight ? 72 : 58;
  };

  player = new Player({ floor: C.floor, solids: C.solids, sea: (x, z) => C.tide(x, z), people: C.couple.where, onStep: (x, z, heading, left, on, gain) => { if (on === 'sand') C.prints.step(x, z, heading, left, 1); C.sound.footstep(on, gain); } });
  const first = SPOTS['cove-wide'];
  if (kept.at) { const [x, y, z, yaw, pitch] = kept.at; player.put(x, z, yaw, pitch, y); } else { player.put(first.x, first.z, 0); player.lookAt(...first.look); }
  C.hour = kept.hour ?? first.hour;
  resize();
  if (innerWidth < innerHeight && innerWidth <= 860) player.dip = -0.42;
  addEventListener('resize', resize);

  if (params.has('film')) {
    const { installFilm } = await import('./app/film');
    layer.hidden = true; installFilm(C, pipe, renderer, params.get('film') === 'tall' ? 'tall' : 'wide', params.get('take') === 'reel' ? 'reel' : 'long', Number(params.get('steps') ?? 8), Number(params.get('size') ?? 1));
    return;
  }

  let time = 0, last = performance.now(), slow = 0, seen = 0, told = false, drawn = 0;
  if (params.has('test')) Object.assign(window, { __play: { player, cove: C, pipe, get mode() { return mode; } } });
  const tests = bench ? installBench(C, pipe, renderer, info) : null;
  renderer.info.autoReset = false;
  renderer.setAnimationLoop(() => {
    if (failing) return;
    const now = performance.now(), real = (now - last) / 1000, dt = Math.min(real, 0.1);
    last = now; time += dt;
    const w = input.take(), cam = pipe.camera;
    if (tests) tests.before(); else if (mode === 'photo') player!.fly(dt, w, cam); else player!.walk(dt, w, cam);
    if (mode !== 'title') player!.dip *= Math.exp(-dt * 3.2);
    C.flow = tests ? tests.flow : mode === 'walk' || mode === 'photo' ? (flow ? FLOW : 0) : 0;
    C.player.copy(tests?.visitor ? pipe.camera.position : tests || mode === 'title' || mode === 'photo' ? NOWHERE : player!.head);
    // Eyes keep more in focus than a camera does; photo mode is the camera.
    pipe.post.fstop.value = !tests && mode !== 'photo' ? 11 : 4;
    pipe.begin(dt, time);
    C.update(dt);
    if (!tests) { ui.time(C.hour); ui.night((U.night.value as number) > 0.45); }
    renderer.info.reset();
    pipe.render(dt);
    drawn++;
    if (shoot) { shoot = false; canvas.toBlob((b) => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `drift-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); ui.note('Picture saved to your downloads.', 2.5); }, 'image/png'); }
    tests?.after();
    // Say so once if this machine is struggling, and what helps.
    if (!tests && mode === 'walk' && !told && document.visibilityState === 'visible') {
      seen += real; slow += 1;
      if (seen > 6) { told = true; const fps = slow / seen; if (fps < 14) ui.note(quality === FULL ? `This runs at ${Math.max(1, Math.round(fps))} frames a second here. Preview is lighter. On a laptop with two graphics chips, setting the browser to High performance in the system's graphics settings helps most.` : `This runs at ${Math.max(1, Math.round(fps))} frames a second here. On a laptop with two graphics chips, set the browser to High performance in the system's graphics settings.`, 24, quality === FULL ? { label: 'Switch to Preview', run: () => switchTo('preview') } : undefined); }
    }
  });
  renderer.onDeviceLost = ((i: { message?: string }) => { failing = true; console.info('Graphics connection lost', i?.message); layer.hidden = false; ui.note('The graphics card dropped its connection. Reload to go on.', 3600, { label: 'Reload', run: () => location.reload() }); }) as typeof renderer.onDeviceLost;

  // Draw a few frames behind the page before showing the way in. The first ones wait for the driver to compile every
  // shader, seconds on a new machine. A page in the background draws nothing, so do not wait for ever.
  const queue = (renderer as unknown as { backend: { device?: GPUDevice } }).backend.device?.queue;
  const settled = async () => { while (drawn < 4) await new Promise((res) => setTimeout(res, 50)); await queue?.onSubmittedWorkDone(); };
  await Promise.race([settled(), new Promise((res) => setTimeout(res, 15000))]);
  ui.ready();
  if (kept.resume) { keep({ resume: false }); ui.enter(); go('menu'); }
}
const NOWHERE = new THREE.Vector3(0, -60, 0);

boot().catch((e) => { console.error(e); window.__driftError = String((e as Error).stack); });
