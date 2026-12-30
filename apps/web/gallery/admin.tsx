import type { KeySays } from '@sang/protocol';
import { t } from '@sang/words';
import { useState } from 'react';
import { Admin } from '@/screens/admin/Admin.tsx';
import { AdminLog } from '@/screens/admin/Log.tsx';
import { Storage, type StorageView } from '@/screens/admin/Storage.tsx';
import { NotFound } from '@/screens/NotFound.tsx';
import type { Loaded } from '@/ui';
import { DAY, EVERY_ROOM, ME, NOW, PEOPLE, STORAGE } from './data.ts';

const nope = () => {};

/** The admin's pages. `?key=wrong`, `?key=spent`, `?key=none`: what Google says to the key. */
export function AdminScreen({
  path,
  query,
  of,
}: {
  path: string;
  query: URLSearchParams;
  of: <T>(data: T, none?: T) => Loaded<T>;
}) {
  const [site, setSite] = useState({ signUps: false, calls: true, chat: true, maxPeople: 8, callMax: 6 });
  const [storage, setStorage] = useState<StorageView>({ sort: 'new', by: '', pinned: false });
  const keySays = (query.get('key') as KeySays) ?? 'works';
  if (path === '/admin')
    return (
      <Admin
        me={ME}
        now={NOW}
        q=""
        onQ={nope}
        of={of({
          people: PEOPLE,
          peopleTotal: 6,
          invites: [{ id: 'i', by: ME, createdAt: NOW, expiresAt: NOW + DAY * 0.6 }],
          rooms: EVERY_ROOM,
          settings: site,
          sources: {
            state: 'ready',
            data: {
              drive: keySays,
              youtube: keySays,
              triedAt: keySays === 'none' ? null : NOW - 150_000,
              storage: keySays !== 'none',
            },
          },
          storage: t('{used} of {limit}', { used: '31 GB', limit: '40 GB' }),
        })}
        onInvite={nope}
        onEndInvite={nope}
        onNewPerson={nope}
        onPerson={nope}
        onCloseRoom={nope}
        onSettings={(c) => setSite((s) => ({ ...s, ...c }))}
      />
    );
  if (path === '/admin/storage')
    return (
      <Storage
        now={NOW}
        view={storage}
        onView={(c) => setStorage((s) => ({ ...s, ...c }))}
        of={of(STORAGE, { copies: [], total: 0, used: 0, limit: 40e9, sounds: 0, converting: null, people: [] })}
        onPlay={nope}
        onShrink={nope}
        onStopShrink={nope}
        onKeep={nope}
        onOnlyMine={nope}
        onRemove={nope}
        onDelete={nope}
        onCleanUp={nope}
      />
    );
  if (path === '/admin/log')
    return (
      <AdminLog
        of={of(
          {
            lines: [
              {
                id: '1',
                who: ME,
                did: t('closed {room}, a room of {whom}', { room: 'Cartoons', whom: 'mira' }),
                when: '21:40',
                day: t('Today'),
              },
              { id: '2', who: ME, did: t('trusted {whom}', { whom: 'theo' }), when: '18:02', day: t('Today') },
              { id: '3', who: ME, did: t('made an invite link'), when: '09:15', day: t('Yesterday') },
            ],
          },
          { lines: [] },
        )}
      />
    );
  return <NotFound />;
}
