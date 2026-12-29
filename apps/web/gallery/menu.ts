import { Bookmark, CheckCheck, Download, Info, ListPlus, Pencil, Trash2, Users } from 'lucide-react';
import { type FilmView, type MenuGroups, say } from '@/ui';
import { go } from './router.tsx';

export const menuOf = (f: FilmView): MenuGroups => [
  [
    { label: 'Details', icon: Info, onSelect: () => go(`/video/${f.id}`) },
    { label: 'Watch in a room', icon: Users, onSelect: () => say('Pick a room') },
    { label: 'Save to playlist', icon: ListPlus, onSelect: () => say('Saved to Friday films') },
  ],
  [
    { label: 'Download', icon: Download, note: 'Into Sang, on this device', onSelect: () => say('Downloading') },
    { label: 'Keep a copy in Sang', icon: Bookmark, note: 'Plays even if the link stops', onSelect: () => {} },
    { label: 'Mark as watched', icon: CheckCheck, onSelect: () => {} },
    { label: 'Rename', icon: Pencil, onSelect: () => {} },
  ],
  [
    {
      label: 'Remove from Library',
      icon: Trash2,
      danger: true,
      onSelect: () => say('Removed', { action: { label: 'Undo', onClick: () => {} } }),
    },
  ],
];
