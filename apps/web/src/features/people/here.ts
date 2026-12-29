import type { Person } from '@sang/protocol';

export interface Here {
  account: string;
  name: string;
  you: boolean;
  devices: number;
  /** On none of their devices for a moment: the connection broke, and their place is kept. */
  away: boolean;
  /** Everyone's film is waiting for one of their devices. */
  loading: boolean;
}

/** Everyone in the room, each person once however many devices they brought, in the order they came. */
export function here(people: readonly Person[], me: string | null, loading: ReadonlySet<string>): Here[] {
  const mine = people.find((p) => p.id === me)?.account;
  const all = new Map<string, Here>();
  for (const { id, account, name, away } of people) {
    const was = all.get(account);
    all.set(account, {
      account,
      name,
      you: account === mine,
      devices: (was?.devices ?? 0) + (away ? 0 : 1),
      away: away && (was?.away ?? true),
      loading: loading.has(id) || Boolean(was?.loading),
    });
  }
  return [...all.values()];
}
