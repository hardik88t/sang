import type { Deed, LogEntry } from '@sang/protocol';
import { count } from '@/ui/words.ts';

// What the log says. The server keeps only what was done and to whom.

type Entry = Pick<LogEntry, 'whom' | 'detail'>;
const DID: Record<Deed, (e: Entry) => string> = {
  'person.add': ({ whom }) => `made an account for ${whom}`,
  'person.trust': ({ whom }) => `trusted ${whom}`,
  'person.distrust': ({ whom }) => `stopped trusting ${whom}`,
  'person.admin': ({ whom }) => `made ${whom} an admin`,
  'person.unadmin': ({ whom }) => `made ${whom} not an admin any more`,
  'person.link': ({ whom }) => `made a sign-in link for ${whom}`,
  'person.signOut': ({ whom }) => `signed ${whom} out everywhere`,
  'person.remove': ({ whom }) => `deleted the account of ${whom}`,
  'invite.make': () => 'made an invite link',
  'invite.end': () => 'turned off an invite link',
  'settings.change': ({ detail }) => changed(detail),
  'room.close': ({ whom, detail }) => (detail ? `closed ${detail}, a room of ${whom}` : `closed a room of ${whom}`),
};
export const didWhat = (entry: LogEntry): string => DID[entry.what](entry);

const SWITCH: Record<string, (value: unknown) => string> = {
  signUps: (on) => (on ? 'let anyone make an account' : 'let people in by invite only'),
  calls: (on) => `turned calls ${on ? 'on' : 'off'}`,
  chat: (on) => `turned live chat ${on ? 'on' : 'off'}`,
  maxPeople: (n) => `let ${count(Number(n), 'person', 'people')} in a room`,
  callMax: (n) => `let ${count(Number(n), 'camera')} in a call`,
};
function changed(detail: string | null): string {
  const change = JSON.parse(detail ?? '{}') as Record<string, unknown>;
  const said = Object.entries(change).flatMap(([name, value]) => SWITCH[name]?.(value) ?? []);
  return said.join(', ') || 'changed the settings';
}

/** "Today", "Yesterday", "Saturday 26 December". */
export function dayOf(at: number, now: number): string {
  const day = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  const before = Math.round((day(now) - day(at)) / 86_400_000);
  if (before === 0) return 'Today';
  if (before === 1) return 'Yesterday';
  return new Date(at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
}
export const timeOf = (at: number): string =>
  new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
