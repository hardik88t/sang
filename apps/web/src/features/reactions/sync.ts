// Your emojis are the same on all your devices: which ones are on, the whole list, and its order. What's set here is
// used at once and sent a moment later, without a connection when there is one again. How the bar looks and where it
// stands is each device's own.
import { type Me, type OwnEmojis, routes } from '@sang/protocol';
import { api } from '@/app/api.ts';
import { meQuery, queryClient } from '@/app/queries.ts';
import { kept } from './kept.ts';
import { DEFAULTS, type OfEmojis, readEmojis, reactionSettings } from './settings.ts';

const SEND_MS = 800;

interface Record {
  /** The account these were last the same as, and when its own had changed. */
  of: number;
  at: number;
  was: OwnEmojis | null;
  /** What this device had before the account's took its place, until someone changes them here. */
  before: OfEmojis | null;
}
export const record = kept<Record>('sang-emojis', ({ of, at, was, before }) => ({
  of: Number(of) || 0,
  at: Number(at) || 0,
  was: (was as OwnEmojis | undefined) ?? null,
  before: (before as OfEmojis | undefined) ?? null,
}));

const same = (a: OfEmojis, b: OfEmojis) => `${a.emojis}|${a.list}` === `${b.emojis}|${b.list}`;
const ofAccount = ({ on, list, had }: OwnEmojis): OfEmojis => readEmojis(on, list, had);

/** What to do now that the account's are known, or something changed here. */
export function next(
  here: OfEmojis,
  viewer: number,
  theirs: (OwnEmojis & { at: number }) | null,
  { of, at, was }: Omit<Record, 'before'>,
): 'send' | 'take' | 'take and remember' | null {
  if (of !== viewer) {
    const untouched = same(here, DEFAULTS);
    if (!theirs) return untouched ? null : 'send';
    return untouched || same(here, ofAccount(theirs)) ? 'take' : 'take and remember';
  }
  if (was && !same(here, ofAccount(was))) return 'send';
  return theirs && theirs.at > at ? 'take' : null;
}

let sending = false;
async function send(viewer: number) {
  if (sending) return;
  sending = true;
  const { emojis, list, had } = reactionSettings.get();
  const was: OwnEmojis = { on: [...emojis], list: [...list], had };
  try {
    const { at } = await api(routes.auth.keepEmojis, was);
    record.set({ of: viewer, at, was });
    queryClient.setQueryData(meQuery.queryKey, (me: Me | undefined) =>
      me?.account && me.viewer?.id === viewer ? { ...me, account: { ...me.account, emojis: { ...was, at } } } : me,
    );
  } catch {
    return; // without a connection: it's still other than what was sent, and goes the next time
  } finally {
    sending = false;
  }
  look(); // it may have changed in the meantime
}

function look() {
  const me = queryClient.getQueryData(meQuery.queryKey);
  if (!me?.viewer || !me.account) return;
  const theirs = me.account.emojis;
  const { emojis, list } = reactionSettings.get();
  const does = next({ emojis, list }, me.viewer.id, theirs, record.get());
  if (does === 'send') return void send(me.viewer.id);
  if (!does || !theirs) return;
  const { at, ...was } = theirs;
  record.set({ of: me.viewer.id, at, was, before: does === 'take and remember' ? { emojis, list } : null });
  reactionSettings.set(ofAccount(was));
}

/** From when the page is up, as long as it's open. */
export function syncEmojis() {
  let timer = 0;
  look();
  queryClient.getQueryCache().subscribe(({ query, type }) => {
    if (type === 'updated' && query.queryKey[0] === meQuery.queryKey[0]) look();
  });
  reactionSettings.subscribe(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(look, SEND_MS);
  });
  addEventListener('online', look);
}
