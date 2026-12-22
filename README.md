# Drift

A small cove you can walk around in your browser: golden light, a fisherman's hut, and the old couple
who live there. Every model, texture, shader and sound is made in code. Nothing is downloaded except
the program itself, 1.4 MB in all.

![The cove at golden hour](shots/01-cove-wide.jpg)

| | |
|---|---|
| ![Water on the sand](shots/02-shore-close.jpg) | ![The old tree against the sun](shots/03-tree-sun.jpg) |
| ![Inside the hut](shots/04-hut-inside.jpg) | ![A gull and a shore crab](shots/05-wildlife.jpg) |
| ![The couple on the porch at sunset](shots/06-porch-sunset.jpg) | ![The cove at night](shots/07-cove-night.jpg) |

More in [`shots/`](shots).

## Run it

You need [Node](https://nodejs.org) 20.19 or newer.

```
npm install
npm run dev
```

Open http://localhost:5188. The first visit builds the world and takes about 25 seconds; after that it
is remembered in the browser and takes about 10. (With WebGL 2 the first visit is closer to 45.)

The finished site is in [`dist/`](dist). It is plain files with relative paths, so any static host will
do, in a sub-folder too. `npm run build` makes it again.

**On a Windows laptop with two graphics chips,** browsers use the slower one unless told otherwise. In
Settings > System > Display > Graphics, add the browser's real program, choose High performance, and restart
the browser. This matters more than anything else for speed. A desktop launcher does not count; the usual
places are:

- Firefox: `C:\Program Files\Mozilla Firefox\firefox.exe`
- Chrome: `C:\Program Files\Google\Chrome\Application\chrome.exe`

## Controls

| | Mouse and keyboard | Touch |
|---|---|---|
| Walk, wade, swim | `W A S D` or arrows, `Shift` to go faster | left thumb |
| Look | mouse (or drag, if the mouse cannot be captured) | right thumb |
| Time of day and settings | `Esc` | button in the corner |
| Photo mode | `P`: free camera, `Q` `E` down and up, wheel to zoom, `Enter` saves a picture | in the menu |
| Sound on and off | `M` | in the menu |

The menu lies along the lower edge so the picture stays visible while you drag the time. It also says
what the couple are doing at that hour. **Full** is the real thing. **Preview** draws fewer pixels,
blades and rays, for weaker machines; phones and browsers without WebGPU start with it.

## Things to look for

- He mends the net, sees to the boat, and sits on the porch at sunset. She hangs out and takes in the
  washing, cooks (watch the chimney), sweeps, and lights the lamp when it gets dark. Both look up when
  you come near.
- Your footprints stay in the sand until a wave takes them.
- The gulls leave if you crowd them. The crickets near you fall silent. The cat does not care.

## How the pictures are made

Three.js, TypeScript and Vite, with WebGPU where the browser has it and WebGL 2 where it does not. All
shaders are written once, in three's shading language, and run on both.

**Light.** The sky is computed from the physics of air (Rayleigh, ozone and dust, after Hillaire). The
same sky lights the scene. The sun casts soft shadows from four stabilised cascades that sharpen towards
the point of contact. Bounced light comes from two places: a screen-space search with a visibility
bitmask everywhere, and in and around the hut a grid of light probes that trace rays through a voxel
copy of the building. Lamp and lantern have their own shadow maps.

**Water.** The open sea is a wind spectrum turned into waves by a Fourier transform on the graphics card.
Near the shore a shallow-water solver takes over: 512 x 512 columns of water that really run up the sand,
pile against the rocks and drain back, leaving it wet. Foam, stranded foam lines, caustics and the
see-through shallows all read from that simulation.

**Ground and plants.** Twelve materials (sand, granite, bark, planks and so on) are baked at start-up
from noise, with relief, roughness and occlusion. Rocks are sculpted from distance fields and split
along joints. The tree is grown branch by branch towards light and wind, and carries about 98,000
leaves. Grass is drawn blade by blade, some 130,000 of them around
you at any moment.

**Living things.** The people and animals are sculpted from distance fields too, garment by garment. The
couple have no recorded animation: a solver places hips, hands and feet, so feet stay planted and hands
stay on the broom. Fur and beards are strands drawn in shells. The washing is a cloth simulation in the
same wind as the grass.

**Camera.** Volumetric clouds, haze with light shafts, lens blur, bloom, automatic exposure and white
balance, a film-like tone curve, a little grain. Temporal filtering ties the frames together.

**Sound.** 44 sounds are calculated sample by sample, then placed around you live. The surf is
driven by the same swell that moves the water, the creaks by the boat, the crickets by nightfall, and
the hut's walls muffle the sea.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the details, [NOTES.md](NOTES.md) the working notes.

## Speed

Measured on a laptop with an RTX 2050 (4 GB) in Chrome, December 2026.

| | Size | Frames a second | Draw calls | Triangles |
|---|---|---|---|---|
| Full, WebGPU | 1600 x 900 | 16 to 21 | 283 to 427 | 46 to 64 million |
| Full, WebGPU | 1920 x 1080 | 12 to 15 | 283 to 427 | 46 to 64 million |
| Preview, WebGPU | 1600 x 900 | 34 to 44 | 289 to 423 | 28 to 44 million |
| Preview, WebGL 2 | 960 x 540 | 36 to 43 | 289 to 423 | 28 to 44 million |

Where a full frame goes at 1920 x 1080, wide view, in milliseconds on the graphics card: bounce light 18,
scene 14, shadows 9, sea simulation 7, clouds 5, lighting 5, probes 3, water 3, haze 2, camera effects 2.

Looks came before speed throughout. A faster card is worth having.

## Checks

These drive an installed Chrome, so run `npx playwright install chrome` once if you have none.

| | |
|---|---|
| `npm run shots` | photographs every named view and prints speed; stops on any console error |
| `node tools/play.mjs [--phone]` | opens the page like a visitor and photographs every screen |
| `node tools/walk-test.mjs` | 260 random walkers looking for holes, and a tour from beach to bed to jetty |
| `node tools/listen.mjs` | loudness and tone of the sound mix at six places |
| `node tools/check-dist.mjs` | serves `dist/` as plain files and times a first and a second visit |
| `node tools/firefox.mjs [query]` | runs it in an invisible Firefox and says which graphics chip it got |
| `node tools/film.mjs look\|shoot\|sound\|cut wide\|tall` | the showcase film, drawn offline one frame at a time: stills to judge, lossless shots, the cove's own sound for each, then the cross-faded cut (needs ffmpeg; `FFMPEG` can point to it) |

## Known limits

- Firefox has only been tested in an invisible window: 19 frames a second in Full at 1280 x 720 on the laptop above.
- Clouds do not cast shadows on the ground.
- Under water there is nothing to see: you swim with your head up.
- The couple walk around furniture but not around you; you step aside for them.
