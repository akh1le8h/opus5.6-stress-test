// Everything the generator workers can do.
import { farRows, maskRows, shapeRows } from '../world/heightfield';
import { buildRock } from '../world/rockgen';

type Rows = { from: number; to: number };
export const jobs = {
  heightRows: (a: Rows) => shapeRows(a.from, a.to),
  farRows: (a: Rows) => farRows(a.from, a.to),
  maskRows: (a: Rows) => maskRows(a.from, a.to),
  rock: buildRock,
};
export type Jobs = typeof jobs;
