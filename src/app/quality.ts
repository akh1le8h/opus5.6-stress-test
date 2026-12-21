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
}

export const FULL: Quality = {
  name: 'full',
  scale: 1,
  maxPixels: 2560 * 1440,
  shadowSize: 2048,
  shadowSplits: [9, 30, 95, 360],
  shadowSearch: 12,
  shadowFilter: 20,
  terrainGrid: 256,
  textureSize: 2048,
};

export const PREVIEW: Quality = {
  name: 'preview',
  scale: 0.6,
  maxPixels: 1280 * 720,
  shadowSize: 1024,
  shadowSplits: [12, 40, 120, 320],
  shadowSearch: 5,
  shadowFilter: 7,
  terrainGrid: 128,
  textureSize: 1024,
};
