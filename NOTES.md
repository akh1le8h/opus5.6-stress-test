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

1. [ ] Cove at golden hour
2. [ ] Hut, porch, laundry, smoke, jetty, boat
3. [ ] Wildlife
4. [ ] The couple
5. [ ] Sound
6. [ ] Final polish of the seven shots, README, production build
