// Finds how a film can be played by this browser. Fetched only for a film that needs it: it brings the media tools.
import { type FeedOptions, feedPieces } from '../pieces/feed.ts';
import { type MediaTools, webTools } from '../sound/tools.ts';
import { CannotOpen, type Opened } from '../types.ts';
import { type Inside, lookInside } from './look.ts';
import { browserCan, type Can, planFor } from './plan.ts';

/** Hands the film to the <video> in pieces, until it's told to stop. `url`: where it is now, for addresses run out. */
export type Feed = (el: HTMLVideoElement, url: string, hears: Pick<FeedOptions, 'failed'>) => () => void;

/** How a film is played here. */
export interface Suited {
  /** null: the <video> plays the file by itself. */
  feed: Feed | null;
  /** The track of its file that is heard then, from 1. null: not known. */
  sound: number | null;
  /** What its sound is, when nothing here can play it. */
  mute: string | null;
}
const AS_IT_IS: Suited = { feed: null, sound: null, mute: null };

/** Looks inside the film. `language`: of the sound they picked on an earlier one. Throws when nothing here can show its picture. */
export async function suit(
  { url, file, length = null }: Pick<Opened, 'url' | 'file' | 'length'>,
  language: string | null,
  tools: MediaTools = webTools,
  can: Can = browserCan(),
): Promise<Suited> {
  let inside: Inside;
  try {
    inside = await lookInside(file ?? url, tools);
  } catch {
    // Its site lets only a player in, or this isn't a kind of file anyone here can read: the <video> has the last word.
    return AS_IT_IS;
  }
  const plan = planFor(inside, can, language);
  if (plan.do === 'nothing')
    throw new CannotOpen(
      'picture',
      `This film’s picture is ${plan.picture}, which this browser can’t show. Another browser or device may.`,
    );
  if (plan.do === 'play') return { feed: null, sound: plan.sound, mute: plan.mute };
  const { picture, sound, mute } = plan;
  return {
    feed: (el, now, { failed }) => feedPieces(el, { source: file ?? now, tools, picture, sound, length, failed }),
    sound: sound?.number ?? null,
    mute,
  };
}
