import type { Deed, LogEntry } from '@sang/protocol';
import { locale, t } from '@sang/words';
import { bytes, count } from '@/ui/words.ts';

// What the log says. The server keeps only what was done and to whom.

interface Entry {
  whom: string;
  detail: string | null;
}
const DID: Record<Deed, (e: Entry) => string> = {
  'person.add': ({ whom }) => t('made an account for {whom}', { whom }),
  'person.trust': ({ whom }) => t('trusted {whom}', { whom }),
  'person.distrust': ({ whom }) => t('stopped trusting {whom}', { whom }),
  'person.admin': ({ whom }) => t('made {whom} an admin', { whom }),
  'person.unadmin': ({ whom }) => t('made {whom} not an admin any more', { whom }),
  'person.link': ({ whom }) => t('made a sign-in link for {whom}', { whom }),
  'person.signOut': ({ whom }) => t('signed {whom} out everywhere', { whom }),
  'person.remove': ({ whom }) => t('deleted the account of {whom}', { whom }),
  'invite.make': () => t('made an invite link'),
  'invite.end': () => t('turned off an invite link'),
  'settings.change': ({ detail }) => changed(detail),
  'room.close': ({ whom, detail }) =>
    detail ? t('closed {room}, a room of {whom}', { room: detail, whom }) : t('closed a room of {whom}', { whom }),
  'film.mine': (e) => t('took {film} into only their own Library', { film: filmOf(e) }),
  'film.remove': (e) => t('deleted {film} from every Library', { film: filmOf(e) }),
  'storage.clear': ({ detail }) => t('cleaned up the storage, and got {size} back', { size: bytes(Number(detail)) }),
};
/** Someone's private film has no name here. */
const filmOf = ({ whom: whose, detail }: Entry) =>
  detail ? t('{title}, a film of {whose}', { title: detail, whose }) : t('a private film of {whose}', { whose });
export const didWhat = ({ what, whom, detail }: LogEntry): string =>
  DID[what]({ whom: whom ?? t('an account that’s gone'), detail });

const SWITCH: Record<string, (value: unknown) => string> = {
  signUps: (on) => (on ? t('let anyone make an account') : t('let people in by invite only')),
  calls: (on) => (on ? t('turned calls on') : t('turned calls off')),
  chat: (on) => (on ? t('turned live chat on') : t('turned live chat off')),
  maxPeople: (n) => t('let {people} in a room', { people: count(Number(n), 'person', 'people') }),
  callMax: (n) => t('let {cameras} in a call', { cameras: count(Number(n), 'camera') }),
};
function changed(detail: string | null): string {
  const change = JSON.parse(detail ?? '{}') as Record<string, unknown>;
  const said = Object.entries(change).flatMap(([name, value]) => SWITCH[name]?.(value) ?? []);
  return said.join(', ') || t('changed the settings');
}

/** "Today", "Yesterday", "Saturday 26 December". */
export function dayOf(at: number, now: number): string {
  const day = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  const before = Math.round((day(now) - day(at)) / 86_400_000);
  if (before === 0) return t('Today');
  if (before === 1) return t('Yesterday');
  return new Date(at).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
}
export const timeOf = (at: number): string =>
  new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
