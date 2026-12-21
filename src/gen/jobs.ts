// Everything the generator workers can do.
import { finishHeightfield, shapeRows } from '../world/heightfield';

export const jobs = {
  heightRows: (a: { from: number; to: number }) => shapeRows(a.from, a.to),
  heightFinish: (a: { h: Float32Array }) => finishHeightfield(a.h),
};
export type Jobs = typeof jobs;
