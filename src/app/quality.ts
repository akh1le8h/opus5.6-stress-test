// Everything that differs between the two quality modes.
export interface Quality {
  name: 'full' | 'preview';
  /** Internal resolution relative to CSS pixels x device ratio, and its ceiling in pixels. */
  scale: number;
  maxPixels: number;
  shadowSize: number;
  shadowSplits: number[];
  shadowSearch: number;
  shadowFilter: number;
  terrainGrid: number;
  textureSize: number;
  /** Shallow-water cells per side, caustic grid, reflection march steps. */
  surfCells: number;
  causticGrid: number;
  ssrSteps: number;
  /** Share of the full number of grass blades. */
  grass: number;
  cloudScale: number;
  cloudSteps: number;
  /** Share of shells, pebbles and weed. */
  clutter: number;
  giSlices: number;
  giSteps: number;
  contactSteps: number;
  hazeSteps: number;
  /** Rays per light probe and frame; voxel steps for lamp shadows. */
  probeRays: number;
  lampSteps: number;
  smokeSteps: number;
  furShells: number;
}

export const FULL: Quality = {
  name: 'full',
  scale: 1,
  maxPixels: 2560 * 1440,
  shadowSize: 2048,
  shadowSplits: [6, 17, 48, 150],
  shadowSearch: 12,
  shadowFilter: 20,
  terrainGrid: 256,
  textureSize: 2048,
  surfCells: 512,
  causticGrid: 340,
  ssrSteps: 36,
  grass: 1,
  cloudScale: 0.75,
  cloudSteps: 128,
  clutter: 1,
  giSlices: 2,
  giSteps: 9,
  contactSteps: 14,
  hazeSteps: 28,
  probeRays: 64,
  lampSteps: 64,
  smokeSteps: 40,
  furShells: 20,
};

export const PREVIEW: Quality = {
  name: 'preview',
  scale: 0.6,
  maxPixels: 1280 * 720,
  shadowSize: 1024,
  shadowSplits: [9, 26, 60, 150],
  shadowSearch: 5,
  shadowFilter: 7,
  terrainGrid: 128,
  textureSize: 1024,
  surfCells: 256,
  causticGrid: 160,
  ssrSteps: 14,
  grass: 0.3,
  cloudScale: 0.4,
  cloudSteps: 60,
  clutter: 0.45,
  giSlices: 1,
  giSteps: 5,
  contactSteps: 6,
  hazeSteps: 10,
  probeRays: 24,
  lampSteps: 30,
  smokeSteps: 14,
  furShells: 9,
};
