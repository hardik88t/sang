import type { ShownLine } from '@sang/moments/web';
import { t } from '@sang/words';

/** "mira", "mira and leo", "mira and 2 others" */
function names(all: readonly string[]): string {
  const [first = '', second] = all;
  if (!second) return first;
  return all.length === 2
    ? t('{first} and {second}', { first, second })
    : t('{first} and {n} others', { first, n: all.length - 1 });
}

/** Everyone once, by the last thing they did: who came in, then who left. */
function inWords(run: readonly ShownLine[]): string {
  const last = new Map(run.flatMap(({ moved }) => (moved ? [[moved.name, moved.in] as const] : [])));
  return [true, false]
    .map((here) => ({ here, who: [...last].filter(([, isIn]) => isIn === here).map(([name]) => name) }))
    .filter(({ who }) => who.length)
    .map(({ here, who }) =>
      here ? t('{names} joined', { names: names(who) }) : t('{names} left', { names: names(who) }),
    )
    .join(' · ');
}

/** People coming and going one after the other are one line, which keeps its place while it grows. */
export function comingsAndGoings(lines: readonly ShownLine[]): readonly ShownLine[] {
  const shown: ShownLine[] = [];
  let run: ShownLine[] = [];
  const close = () => {
    const [first, second] = run;
    if (first) shown.push(second ? { ...first, text: inWords(run) } : first);
    run = [];
  };
  for (const line of lines) {
    if (line.moved) run.push(line);
    else {
      close();
      shown.push(line);
    }
  }
  close();
  return shown;
}
