// The couple's timetable, and how it reads as a sentence.
export type Who = 'him' | 'her';
export type Task = 'sleep' | 'table' | 'boat' | 'mend' | 'bench' | 'cook' | 'hang' | 'take' | 'sweep' | 'light';

/** When each task begins. */
export const DAY: Record<Who, [number, Task][]> = {
  him: [[0, 'sleep'], [5.7, 'table'], [6.9, 'boat'], [8.1, 'mend'], [11.3, 'boat'], [12.2, 'table'], [13.2, 'mend'], [15.4, 'boat'], [16.4, 'mend'], [18.5, 'bench'], [19.85, 'table'], [22.3, 'sleep']],
  her: [[0, 'sleep'], [5.4, 'cook'], [6.9, 'table'], [7.4, 'hang'], [8.7, 'sweep'], [10, 'bench'], [11, 'cook'], [12.2, 'table'], [13.2, 'sweep'], [14.4, 'bench'], [15.8, 'cook'], [17.2, 'sweep'], [18.05, 'take'], [18.55, 'bench'], [19.8, 'light'], [20.05, 'cook'], [20.7, 'table'], [22.3, 'sleep']],
};
export const taskAt = (who: Who, h: number): Task => { let t = DAY[who][0][1]; for (const [at, k] of DAY[who]) if (h >= at) t = k; return t; };

const SAYS: Record<Task, string> = { sleep: 'is asleep', table: 'sits at the table', boat: 'sees to the boat', mend: 'mends the net', bench: 'rests on the porch', cook: 'cooks', hang: 'hangs out the washing', take: 'takes in the washing', sweep: 'sweeps the porch', light: 'lights the lamp' };
const BOTH: Partial<Record<Task, string>> = { sleep: 'They are both asleep.', table: 'They sit at the table together.', bench: 'They sit on the porch and watch the sea.' };
export function chronicle(h: number): string { const a = taskAt('him', h), b = taskAt('her', h); return a === b && BOTH[a] ? BOTH[a]! : `He ${SAYS[a]}, she ${SAYS[b]}.`; }
