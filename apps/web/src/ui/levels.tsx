import { type Phrase, t } from '@sang/words';
import { Globe, Link2, Lock } from 'lucide-react';
import type { Icon } from './button.tsx';
import type { Option } from './choice.tsx';

/** Who can see a thing. The words are the same everywhere it comes up. */
export type Level = 'private' | 'unlisted' | 'public';
export const LEVEL: Record<Level, { label: Phrase; icon: Icon }> = {
  private: { label: 'Private', icon: Lock },
  unlisted: { label: 'Unlisted', icon: Link2 },
  public: { label: 'Public', icon: Globe },
};
const MEANS: Record<'room' | 'playlist' | 'video', Record<Level, Phrase>> = {
  room: {
    private: 'Only you, and anyone you add by username.',
    unlisted: 'Anyone with the link and an account can join. It’s listed only for people who have joined.',
    public: 'On everyone’s Home. Anyone with an account can join.',
  },
  playlist: {
    private: 'Only you see it, and people in a room of yours that you share it with.',
    unlisted: 'Anyone with the link and an account can open it. It isn’t listed for anyone else.',
    public: 'Everyone with an account sees it.',
  },
  video: {
    private: 'Only you see it.',
    unlisted: 'Anyone with the link and an account can open it. It isn’t listed for anyone else.',
    public: 'Everyone with an account sees it.',
  },
};
export const levelOptions = (of: keyof typeof MEANS): Array<Option<Level>> =>
  (['private', 'unlisted', 'public'] as const).map((l) => ({
    value: l,
    icon: LEVEL[l].icon,
    label: t(LEVEL[l].label),
    note: t(MEANS[of][l]),
  }));
