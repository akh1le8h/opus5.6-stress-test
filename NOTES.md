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
4. [ ] The couple
5. [ ] Sound
6. [ ] Final polish of the seven shots, README, production build

## Things to know

- **Return every shader output as one struct.** three r188 removes code that only feeds a variable declared
  outside the function, silently. `surfaceMaterial` packs all targets into a struct for this reason; do the same
  in any new multi-output `Fn`. `node tools/shader.mjs <material>` writes the generated code to `.tmp/`.
- `?debug=normal|albedo|rough|ao` shows a G-buffer channel. `tools/shots.mjs --cam=x,y,z,tx,ty,tz,hour,fov` renders any view.
- Chrome on dual-GPU Windows laptops picks the integrated GPU; the tools pass `--force-high-performance-gpu`.
- Per-pixel noise must be tied to pixels (`ign(q.mul(U.res).floor(), frame)`), never to world position: up close it turns
  into smooth stripes that the temporal filter keeps.
- Closed bodies in `Kit.loft` and `Flesh.grid` orient themselves by their enclosed volume; open sheets need `flip`.
- `tools/shots.mjs "--follow=gull,0,ahead,up,side,hour,fov,lookUp"` rides along with an animal (gull, flying, crab, fish, butterfly, bat).
- Generated data is cached in IndexedDB, keyed by a hash of the generator sources listed in `vite.config.ts`.
