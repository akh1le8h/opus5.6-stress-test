// Everything the generator workers can do.
import { farRows, maskRows, shapeRows } from '../world/heightfield';
import { buildRock } from '../world/rockgen';
import { renderSounds } from '../audio/render';
import { buildCat } from '../life/catgen';
import { buildPerson, type Who } from '../life/peoplegen';
import { buildOldTree, buildShrub } from '../world/treegen';

type Rows = { from: number; to: number };
export const jobs = {
  heightRows: (a: Rows) => shapeRows(a.from, a.to),
  farRows: (a: Rows) => farRows(a.from, a.to),
  maskRows: (a: Rows) => maskRows(a.from, a.to),
  rock: buildRock,
  oldTree: () => buildOldTree(),
  shrub: buildShrub,
  cat: () => buildCat(),
  sounds: () => renderSounds(),
  person: (who: Who) => buildPerson(who),
};
export type Jobs = typeof jobs;
