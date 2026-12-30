// Finds how a film can be played by this browser. Fetched only for a film that needs it: it brings the media tools.

import type { PlayerLook } from '@sang/bridge';
import { t } from '@sang/words';
import { Unfetched } from '@/ui';
import { type Feeding, type FeedOptions, feedPieces } from '../pieces/feed.ts';
import { type MediaTools, webTools } from '../sound/tools.ts';
import { CannotOpen, type Opened } from '../types.ts';
import { type Inside, lookInside } from './look.ts';
import { browserCan, type Can, type Plan, planFor } from './plan.ts';

/** Hands the film to the <video> in pieces, until it's told to stop. `url`: where it is now, for addresses run out. */
export type Feed = (el: HTMLVideoElement, url: string, hears: Pick<FeedOptions, 'failed'>) => Feeding;

/** How a film is played here. */
export interface Suited {
  /** null: the <video> plays the file by itself. */
  feed: Feed | null;
  /** The track of its file that is heard then, from 1. null: not known. */
  sound: number | null;
  /** What its sound is, when nothing here can play it. */
  mute: string | null;
  /** The app's own player has it, and this is what it found in the film. */
  app?: PlayerLook;
  /** Nobody could look inside: its site lets only a player in. */
  unread?: boolean;
}
const AS_IT_IS: Suited = { feed: null, sound: null, mute: null };

export interface SuitTools {
  /** Of the sound they picked on an earlier film. */
  language: string | null;
  /** Asks the app's own player, where there is one. */
  askApp?: ((url: string, mime?: string) => Promise<PlayerLook>) | null;
  /** The page can't keep up with a film here: whatever the app's own player shows goes there. */
  weak?: boolean;
  tools?: MediaTools;
  can?: Can;
}

/**
 * Looks inside the film. The page plays what it plays well by itself; the app's own player has the rest, where there
 * is one. Throws when nothing here can show its picture, and `Unfetched` when what it takes to look can't be had.
 */
export async function suit(
  { url, file, mime, captions, length = null }: Pick<Opened, 'url' | 'file' | 'mime' | 'captions' | 'length'>,
  { language, askApp = null, weak = false, tools = webTools, can = browserCan() }: SuitTools,
): Promise<Suited> {
  // The app gets no file that only this page has.
  const asked = askApp && !file ? askApp(url, mime).catch(() => null) : null;
  if (weak) {
    const app = await asked;
    if (app && isForApp(app, null, false)) return { ...AS_IT_IS, app };
  }
  let missing: Unfetched | null = null;
  const [inside, app]: [Inside | null, PlayerLook | null] = await Promise.all([
    // null: its site lets only a player in, or this isn't a kind of file the page can read.
    lookInside(file ?? url, tools).catch((error: unknown) => {
      if (error instanceof Unfetched) missing = error;
      return null;
    }),
    asked,
  ]);
  const plan = inside && planFor(inside, can, language);
  if (app && isForApp(app, plan, Boolean(captions?.length))) return { ...AS_IT_IS, app };
  if (missing) throw missing;
  if (!plan) return { ...AS_IT_IS, unread: true }; // the <video> has the last word
  if (plan.do === 'nothing')
    throw new CannotOpen(
      'picture',
      t('This film’s picture is {picture}, which this browser can’t show. Another browser or device may.', {
        picture: plan.picture,
      }),
    );
  if (plan.do === 'play') return { feed: null, sound: plan.sound, mute: plan.mute };
  const { picture, sound, mute } = plan;
  return {
    feed: (el, now, { failed }) => feedPieces(el, { source: file ?? now, tools, picture, sound, length, failed }),
    sound: sound?.number ?? null,
    mute,
  };
}

/** The app's own player shows it, and better than the page would. `words`: there are captions next to the film. */
export function isForApp({ picture, sounds, captions }: PlayerLook, plan: Plan | null, words: boolean): boolean {
  if (!picture?.plays || (sounds.length > 0 && !sounds.some((t) => t.plays))) return false;
  const well = plan?.do === 'play' && !plan.mute;
  // A page shows no captions from inside a file.
  return !well || (!words && captions.some((c) => c.plays));
}
