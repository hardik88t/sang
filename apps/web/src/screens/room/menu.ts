import {
  Info,
  Link2,
  ListPlus,
  LogOut,
  Moon,
  Settings2,
  Share2,
  SmilePlus,
  TabletSmartphone,
  UserLock,
} from 'lucide-react';
import type { MenuAction, MenuGroups } from '@/ui';

export interface RoomDoings {
  addVideos?: () => void;
  playLink?: () => void;
  saveQueue?: (() => void) | undefined;
  /** To have what is on here for later. */
  download?: MenuAction | false;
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

/** The room's `⋮`: what is watched, the room, then what is only yours. What can't be done here isn't there. */
export function roomMenu(d: RoomDoings): MenuGroups {
  const { companion } = d;
  return [
    [
      d.addVideos && { label: 'Add videos to the queue', icon: ListPlus, onSelect: d.addVideos },
      d.playLink && { label: 'Play a link', icon: Link2, onSelect: d.playLink },
      d.saveQueue && { label: 'Save the queue as a playlist', icon: ListPlus, onSelect: d.saveQueue },
      d.download,
    ],
    [
      { label: 'Room details', icon: Info, onSelect: d.details },
      { label: 'Share link', icon: Share2, onSelect: d.share },
      d.level && { label: 'Who can open it', icon: UserLock, onSelect: d.level },
    ],
    [
      d.reactions && { label: 'My reactions', icon: SmilePlus, onSelect: d.reactions },
      companion && {
        label: companion.on ? 'Play the film here' : 'Use as a second screen',
        note: companion.on ? undefined : 'Chat, reactions and the call here, the film on your other device',
        icon: TabletSmartphone,
        onSelect: () => companion.set(!companion.on),
      },
      d.sleep && { label: 'Sleep timer', icon: Moon, onSelect: d.sleep },
      d.settings && { label: 'Settings', icon: Settings2, onSelect: d.settings },
      { label: 'Leave the room', icon: LogOut, danger: true, onSelect: d.leave },
    ],
  ];
}
