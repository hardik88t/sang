import { t } from '@sang/words';
import {
  Info,
  Link2,
  ListPlus,
  LogOut,
  Moon,
  Plus,
  Settings2,
  Share2,
  SmilePlus,
  TabletSmartphone,
  UserLock,
} from 'lucide-react';
import type { MenuGroups } from '@/ui';

export interface RoomDoings {
  addVideos?: () => void;
  playLink?: () => void;
  saveQueue?: (() => void) | undefined;
  share: () => void;
  details: () => void;
  /** Only for the owner. */
  level?: (() => void) | undefined;
  reactions?: () => void;
  settings?: () => void;
  sleep?: (() => void) | undefined;
  /** This device only as a second screen, or the film here again. */
  companion?: { on: boolean; set: (on: boolean) => void } | undefined;
  leave: () => void;
}

/** The room's `⋮`: what comes next, the room, then what is only yours. What can't be done here isn't there. */
export function roomMenu(d: RoomDoings): MenuGroups {
  const { companion } = d;
  return [
    [
      d.addVideos && { label: t('Add videos to the queue'), icon: Plus, onSelect: d.addVideos },
      d.playLink && { label: t('Play a link'), icon: Link2, onSelect: d.playLink },
      d.saveQueue && { label: t('Save the queue as a playlist'), icon: ListPlus, onSelect: d.saveQueue },
    ],
    [
      { label: t('Room details'), icon: Info, onSelect: d.details },
      { label: t('Share link'), icon: Share2, onSelect: d.share },
      d.level && { label: t('Who can open it'), icon: UserLock, onSelect: d.level },
    ],
    [
      d.reactions && { label: t('My reactions'), icon: SmilePlus, onSelect: d.reactions },
      companion && {
        label: companion.on ? t('Play the film here') : t('Use as a second screen'),
        note: companion.on ? undefined : t('Chat, reactions and the call here, the film on your other device'),
        icon: TabletSmartphone,
        onSelect: () => companion.set(!companion.on),
      },
      d.sleep && { label: t('Sleep timer'), icon: Moon, onSelect: d.sleep },
      d.settings && { label: t('Settings'), icon: Settings2, onSelect: d.settings },
      { label: t('Leave the room'), icon: LogOut, danger: true, onSelect: d.leave },
    ],
  ];
}
