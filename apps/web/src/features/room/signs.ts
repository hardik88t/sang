// What the list of people and "Waiting for" say of how the film goes with each of them. Loaded with the list, or the film.
import type { Doing, Doings, Person } from '@sang/protocol';
import { t } from '@sang/words';
import type { FilmSign, PersonHere } from '@/screens/room/PeopleHere.tsx';

/** What was said about another film says nothing about this one. The internet and who is away stay as they were. */
const about = ({ turn, pct, slow, ...lasting }: Doing, now: number): Omit<Doing, 'turn'> =>
  turn === now ? { ...lasting, ...(pct === undefined ? {} : { pct }), ...(slow ? { slow } : {}) } : lasting;

/** The one that explains a pause comes first. */
function signsOf({ weak, slow, out }: Omit<Doing, 'turn'>): FilmSign[] {
  return [...(weak ? ['weak' as const] : []), ...(out ? ['out' as const] : []), ...(slow ? [slow] : [])];
}

/** The people of the list, with how the film goes there. On two devices that play it, the one with more to say counts. */
export function withFilm(
  list: readonly PersonHere[],
  people: readonly Person[],
  doings: Doings,
  turn: number,
): PersonHere[] {
  return list.map((person) => {
    const [film] = people
      .flatMap(({ id, name, away }) => (!away && name === person.name && doings[id]) || [])
      .map((doing) => about(doing, turn))
      .map((doing) => ({ pct: doing.pct ?? null, film: signsOf(doing) }))
      .toSorted((a, b) => b.film.length - a.film.length);
    return { ...person, ...film };
  });
}

/** Why the room may have to wait for each of them, behind "Waiting for ravi". Only loading says nothing new there. */
export function reasonsOf(doings: Doings): Record<string, string> {
  return Object.fromEntries(
    Object.entries(doings).flatMap(([id, { weak, out }]) =>
      weak ? [[id, t('weak internet')]] : out ? [[id, t('away from Sang')]] : [],
    ),
  );
}
