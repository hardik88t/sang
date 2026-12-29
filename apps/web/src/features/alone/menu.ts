import { CircleX, ListPlus, Settings2, UsersRound } from 'lucide-react';
import { TOGETHER } from '@/screens/room/RoomBar.tsx';
import type { MenuAction, MenuGroups } from '@/ui';

/** The `⋮` of a film someone watches alone. */
export const aloneMenu = (does: {
  addVideos: () => void;
  download: MenuAction | false;
  together: () => void;
  settings: () => void;
  stop: () => void;
}): MenuGroups => [
  [{ label: 'Add videos to the queue', icon: ListPlus, onSelect: does.addVideos }, does.download],
  [
    { label: TOGETHER, icon: UsersRound, onSelect: does.together },
    { label: 'Settings', icon: Settings2, onSelect: does.settings },
    { label: 'Stop watching', icon: CircleX, onSelect: does.stop },
  ],
];
