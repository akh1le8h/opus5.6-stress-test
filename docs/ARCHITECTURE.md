# Drift - architecture

One fixed island, about 500 x 500 m, generated in the browser at load time. No downloaded
assets: every mesh, texture, shader and sound comes out of this repository's code.

## World axes and scale

Metres. `+x` east, `+z` south, `+y` up, sea level `y = 0`. The heightfield covers 640 x 640 m
centred on the origin. The sun rises in the east over the cove and sets in the west behind the hill.

```
              N  (-z)
     north cliffs ______________
      ___/        FOREST        \___
     /           (60,-95)           \   north headland (175,-20)
    |  HILL + OAK     stream          |
  W |  (-85,-30)   WATERFALL (30,16)  \
    |              POOL (43,26) --- BEACH ( COVE (130,65)   E  sunrise, moonrise
    |   meadow          stream        /
     \        ARCH (8,118)           /
      \___      south headland (120,160)
          \______________________/
              S  (+z)
```

## Renderer

`WebGPURenderer` with its WebGL2 backend as fallback. All shaders are written once in TSL and
compiled to WGSL or GLSL. three.js supplies the renderer, scene graph and shader compiler; the
lighting pipeline is ours.

## Frame

1. **Simulate** - FFT ocean spectrum, shallow-water surf in the cove, foam and sand wetness,
   pool ripples, refracted caustics.
2. **Sky** - Hillaire atmosphere LUTs, cloud shadow map, sky cube -> GGX prefiltered IBL + SH.
3. **Shadows** - 4 stabilised cascades in one atlas, PCSS filtering.
4. **G-buffer** - albedo+AO, normal+roughness, velocity+translucency+specular, reversed-Z depth.
5. **Screen-space** - visibility-bitmask AO and one-bounce GI, contact shadows, SSR.
6. **Lighting** - one full-screen resolve: sun/moon, foliage transmission, IBL, ground bounce,
   sky visibility, caustics, fireflies.
7. **Water** - forward pass that refracts and reflects the lit scene.
8. **Volumetrics** - ray-marched fog, shafts, mist, underwater medium; volumetric clouds.
9. **Particles** - spray, mist, fireflies, dust.
10. **Post** - TAA, depth of field, bloom, auto exposure, filmic curve, grade, aberration,
    vignette, grain.

## Generation at load

| What | Where | How |
|---|---|---|
| Heightfield | worker | hand-placed control points + coast polygon, noise, droplet erosion |
| Cliffs, stacks | workers | signed distance field with joint-block fracture, surface nets |
| Boulders, arch stones | workers | plane-cut and chipped solids |
| Trees | workers | space colonisation + pipe model, individual leaves, baked sky visibility |
| PBR texture sets | GPU | tileable noise -> height -> normal, AO, roughness, albedo |
| Clouds | GPU | Perlin-Worley 3D textures |
