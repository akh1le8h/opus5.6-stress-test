# How Drift is put together

One hand-placed cove of about 50 x 50 m, generated in the browser. `+x` is east (inland), `-x` west (open
sea, sunset), `+z` south, `+y` up; metres; mean sea level is 0. `src/world/layout.ts` holds every position
that matters: shoreline, rocks, tree, hut, jetty, boat, washing line, paths.

## Folders

| Folder | What lives there |
|---|---|
| `src/gfx` | Renderer, G-buffer, shadows, lighting, bounce light, probes, lamps, haze, reflections, post-processing, shared noise |
| `src/sky` | Atmosphere tables, sun, moon and stars, clouds, environment map |
| `src/water` | Wind sea (FFT), shallow-water surf, caustics, foam, the water surface |
| `src/world` | Ground, materials, rocks, tree, grass, scrub, beach debris, footprints, walkable floor and solids, and `cove.ts`, which assembles all of it |
| `src/build` | Joinery kit, hut, furniture, jetty, boat, glass, flames, smoke, things people carry |
| `src/life` | Skeletons, animals, laundry, the couple: figures, solver, gait, paths, timetable |
| `src/audio` | Sound synthesis and the live mix |
| `src/gen` | Worker pool, jobs and cache for the heavy generators |
| `src/app` | Player, input, interface, quality settings, named views, test hooks |
| `tools`, `dev` | Playwright checks; lab pages for single systems |

## Starting up

`main.ts` draws the arrival page, creates the renderer and calls `Cove.create`. Heights, rocks, tree, shrubs,
people, cat and sounds are computed in a pool of workers and kept in IndexedDB. The key contains a hash of the
generator's own source (a Vite plugin in `vite.config.ts` lists which files count), so a changed generator never
meets old data. Meanwhile the graphics card bakes noise, twelve materials, cloud volumes and sky tables. The surf then
runs for 26 simulated seconds so the sea has settled before anyone looks.

## A frame

1. **Simulate.** Surf (shallow water, second-order finite volumes with HLL fluxes, 150 steps a second), wind sea,
   caustics, footprints. On the processor: animals, cloth, the couple.
2. **Shadows.** Four sun or moon cascades share one depth atlas. Two more strips hold six faces each for lamp and
   lantern, drawn only when lit.
3. **Probes.** 21 x 8 x 21 probes around the hut trace 64 rays each through its voxel copy.
4. **G-buffer.** Albedo and occlusion; normal and roughness; object motion, translucency and reflectance; reversed
   depth.
5. **Clouds**, at three quarters of the resolution, accumulated by direction.
6. **Bounce light.** Horizon search with a visibility bitmask, using last frame's picture as the light source.
7. **Lighting.** Sky and lit surfaces in two passes.
8. **Water and glass**, drawn over a copy of the lit scene so they can refract it. Then smoke and haze.
9. **Post.** Temporal anti-aliasing, lens blur, bloom, metering (exposure and white balance), film curve, grain.

Everything opaque uses `surfaceMaterial` (`gfx/gbuffer.ts`), which takes a vertex program and a surface function.
Shadow casters are separate meshes in `shadows.scene`; `userData.cascades` and `userData.lamp` say where they count.

## People

`peoplegen.ts` meshes each garment from its own distance field and gives every vertex up to four bones.
`human.ts` holds goals (hips, bends, hands, feet, gaze) and solves the joints; `ease` blends from one set of goals to the
next, which is how one action melts into another. `gait.ts` plants each foot on the ground until the body has passed over
it. `couple.ts` turns the timetable in `chronicle.ts` into a queue of acts. If the hour jumps, everyone is put in
place at once; if it flows, they walk there.

## WebGL 2

The same node graph compiles to both languages. WebGL 2 allows 16 textures in a fragment shader, and the lighting pass
uses exactly 16: anything new there must replace something.

## Traps worth knowing

See the list at the end of [NOTES.md](../NOTES.md).
