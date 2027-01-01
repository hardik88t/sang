import { groupBy } from '@sang/kit';
import type { Doing, Person } from '@sang/protocol';
import type { CallSeat } from '@sang/protocol/room';
import { t } from '@sang/words';
import type { FilmSign, PersonHere } from '@/screens/room/PeopleHere.tsx';

type Doings = Readonly<Record<string, Doing>>;

/** The one that explains a pause comes first. */
function signsOf({ weak, slow, out }: Doing): FilmSign[] {
  return [...(weak ? ['weak' as const] : []), ...(out ? ['out' as const] : []), ...(slow ? [slow] : [])];
}

/** Why the room may have to wait for each of them, behind "Waiting for ravi". Only loading says nothing new there. */
export function reasonsOf(doings: Doings): Record<string, string> {
  return Object.fromEntries(
    Object.entries(doings).flatMap(([id, { weak, out }]) =>
      weak ? [[id, t('weak internet')]] : out ? [[id, t('away from Sang')]] : [],
    ),
  );
}

/** Everyone inside, once each: someone on two devices is still one person. You come first. */
export function peopleHere(
  people: readonly Person[],
  me: string,
  owner: string | null,
  call: readonly CallSeat[] = [],
  doings: Doings = {},
): PersonHere[] {
  const byName = groupBy(people, (person) => person.name);
  return [...byName]
    .map(([name, devices]) => {
      const seats = call.filter((seat) => devices.some((device) => device.id === seat.id));
      // On two devices that play it, the one that has more to say.
      const film = devices
        .flatMap(({ id, away }) => (!away && doings[id]) || [])
        .map((doing) => ({ pct: doing.pct ?? null, signs: signsOf(doing) }))
        .toSorted((a, b) => b.signs.length - a.signs.length)[0];
      return {
        name,
        me: name === me,
        away: devices.every((device) => device.away),
        inCall: seats.length > 0,
        muted: seats.every((seat) => !seat.mic),
        // One that lost its connection is not a second device: it may be this same one, coming back.
        twoDevices: devices.filter((device) => !device.away).length > 1,
        owner: name === owner,
        pct: film?.pct ?? null,
        film: film?.signs ?? [],
      };
    })
    .toSorted((a, b) => Number(b.me) - Number(a.me));
}
