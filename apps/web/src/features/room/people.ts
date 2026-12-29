import { groupBy } from '@sang/kit';
import type { Person } from '@sang/protocol';
import type { PersonHere } from '@/screens/room/PeopleHere.tsx';

/** Everyone inside, once each: someone on two devices is still one person. You come first. */
export function peopleHere(people: readonly Person[], me: string, owner: string | null): PersonHere[] {
  const byName = groupBy(people, (person) => person.name);
  return [...byName]
    .map(([name, seats]) => ({
      name,
      me: name === me,
      away: seats.every((seat) => seat.away),
      twoDevices: seats.length > 1,
      owner: name === owner,
    }))
    .toSorted((a, b) => Number(b.me) - Number(a.me));
}
