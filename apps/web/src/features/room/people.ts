import { groupBy } from '@sang/kit';
import type { Person } from '@sang/protocol';
import type { CallSeat } from '@sang/protocol/room';
import type { PersonHere } from '@/screens/room/PeopleHere.tsx';

/** Everyone inside, once each: someone on two devices is still one person. You come first. */
export function peopleHere(
  people: readonly Person[],
  me: string,
  owner: string | null,
  call: readonly CallSeat[] = [],
): PersonHere[] {
  const byName = groupBy(people, (person) => person.name);
  return [...byName]
    .map(([name, devices]) => {
      const seats = call.filter((seat) => devices.some((device) => device.id === seat.id));
      return {
        name,
        me: name === me,
        away: devices.every((device) => device.away),
        inCall: seats.length > 0,
        muted: seats.every((seat) => !seat.mic),
        // One that lost its connection is not a second device: it may be this same one, coming back.
        twoDevices: devices.filter((device) => !device.away).length > 1,
        owner: name === owner,
      };
    })
    .toSorted((a, b) => Number(b.me) - Number(a.me));
}
