# Drift - notes

Working notes: what exists, what is next, and what to know before changing things.

## Scope

One hero spot, about 50 x 50 m: a small west-facing cove at golden hour, with a fisherman's hut,
wildlife, and an old couple living their day. Everything is made in code. (The first plan was a
500 m island; its last commit is tagged `island-scope`.)

## Layout

`+x` east (inland), `-x` west (open sea, sunset), `+z` south, `+y` up, metres, mean sea level `y = 0`.

- Waterline: a concave arc, deepest at about `(-4, 0)`, horns at `(-16, -24)` and `(-15, 23)`.
- Hut centre `(8.5, -11)`, 6 x 8 m, porch on the west side facing the sea.
- Jetty from `(-1.5, -10.8)` to `(-16, -9.4)`, boat moored on its south side.
- Old tree rooted at `(1.5, 16.5)` on the bank, leaning west over the sand.
- Big rocks at both horns and a few in the shallows. Grass bank from about `x = 4` eastwards.

## Order of work

1. [x] Cove at golden hour
2. [x] Hut, porch, laundry, smoke, jetty, boat
3. [x] Wildlife
4. [x] The couple
5. [x] Sound
6. [x] Walking, menu, photo mode, touch
7. [x] Final polish of the seven shots, README, production build

## If there is a next round

- Cloud shadows on the ground and sea.
- Bounce light at half resolution would save about 14 ms a frame at 1080p; check leaf edges and the porch first.
- Far shadow cascades could refresh every second or third frame.
- Clavicle joints, so the shoulders of the cardigan do not peak when she reaches up to the line.
- The view under water.

## Things to know

- **Return every shader output as one struct.** three r188 removes code that only feeds a variable declared
  outside the function, silently. `surfaceMaterial` packs all targets into a struct for this reason; do the same
  in any new multi-output `Fn`. `node tools/shader.mjs <material>` writes the generated code to `.tmp/`.
- `?debug=normal|albedo|rough|ao` shows a G-buffer channel. `tools/shots.mjs --cam=x,y,z,tx,ty,tz,hour,fov` renders any view.
- Chrome on dual-GPU Windows laptops picks the integrated GPU; the tools pass `--force-high-performance-gpu`.
- Firefox on Windows gives WebGPU the slow chip unless asked for `high-performance`, and may offer no WebGPU at all in a
  normal window; then Drift runs on WebGL 2 on whatever chip draws the browser, and starts in Preview.
- Per-pixel noise must be tied to pixels (`ign(q.mul(U.res).floor(), frame)`), never to world position: up close it turns
  into smooth stripes that the temporal filter keeps.
- Closed bodies in `Kit.loft` and `Flesh.grid` orient themselves by their enclosed volume; open sheets need `flip`.
- `tools/shots.mjs "--follow=gull,0,ahead,up,side,hour,fov,lookUp"` rides along with an animal (gull, flying, crab, fish, butterfly, bat).
- The couple: `peoplegen.ts` sculpts them (rest pose faces +x), `human.ts` turns goals (hips, hands, feet, gaze) into joints,
  `gait.ts` walks, `nav.ts` holds the web of clear lines, `couple.ts` holds the timetable (`DAY`) and every task. A jump in
  the hour of more than 0.06 puts everyone in place at once; smaller steps let them walk there.
- `tools/shots.mjs ... --seq=16,30 --p=flow:0.0067` makes a contact sheet while time runs (hours per second).
- Jetty frames differ: the kit's `z` points north, `fromJetty(a, b)` counts `b` to the south.
- Sound: `audio/render.ts` computes every sample (worker, cached), `audio/scape.ts` places and mixes them live.
  `node tools/listen.mjs` prints loudness and octave balance at six places.
- Low-resolution buffers with holes (clouds behind objects) need lookups that skip the holes, in the history as well as
  on screen, or everything in front gets a pale rim. `Clouds.clear` does this.
- Generated data is cached in IndexedDB, keyed by a hash of the generator sources listed in `vite.config.ts`.
- The showcase film is one walk without cuts. `src/app/walker.ts` is someone on foot with a camera (feet on a timed path, eyes
  that swing to things, hand-held sway, footsteps); `src/app/takes.ts` scripts a long and a short walk; `src/app/film.ts`
  steps the world by a fixed time per frame (`?film=wide|tall&take=long|reel`). `tools/film.mjs`: `look` (stills at given
  seconds), `rough`, `shoot` (ten-second pieces; restarts itself if the graphics card drops out), `sound`, `cut`.
- Sound and picture must be made with the same `--steps`, or gulls and people drift apart.
- Judge film at full size before a long render: jolts within one frame print as echoes, and small previews hide them.
- Pages for a long render come from their own build in `.tmp/film/`, so editing `src/` meanwhile is safe.
