import { t } from '@sang/words';
import { Bookmark, CheckCheck, Download, Info, ListPlus, Pencil, Trash2, Users } from 'lucide-react';
import { type FilmView, type MenuGroups, say } from '@/ui';
import { go } from './router.tsx';

export const menuOf = (f: FilmView): MenuGroups => [
  [
    { label: t('Details'), icon: Info, onSelect: () => go(`/video/${f.id}`) },
    { label: t('Watch in a room'), icon: Users, onSelect: () => say('Film club') },
    {
      label: t('Save to playlist'),
      icon: ListPlus,
      onSelect: () => say(t('Saved to {list}', { list: 'Friday films' })),
    },
  ],
  [
    {
      label: t('Download'),
      icon: Download,
      note: t('To watch without internet, in Sang'),
      onSelect: () => say(t('One film is coming')),
    },
    {
      label: t('Keep a copy in Sang'),
      icon: Bookmark,
      note: t('So it plays even if the link stops'),
      onSelect: () => {},
    },
    { label: t('Watched'), icon: CheckCheck, onSelect: () => {} },
    { label: t('Rename'), icon: Pencil, onSelect: () => {} },
  ],
  [
    {
      label: t('Remove from Library'),
      icon: Trash2,
      danger: true,
      onSelect: () =>
        say(t('{what} is off your list', { what: f.title }), { action: { label: t('Undo'), onClick: () => {} } }),
    },
  ],
];
