import type { KeySays } from '@sang/protocol';
import { useState } from 'react';
import { Admin } from '@/screens/admin/Admin.tsx';
import { AdminLog } from '@/screens/admin/Log.tsx';
import { Storage, type StorageView } from '@/screens/admin/Storage.tsx';
import { NotFound } from '@/screens/NotFound.tsx';
import type { Loaded } from '@/ui';
import { COPIES, DAY, EVERY_ROOM, NOW, PEOPLE } from './data.ts';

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
        me="asha"
        now={NOW}
        q=""
        onQ={nope}
        of={of({
          people: PEOPLE,
          peopleTotal: 6,
          invites: [{ id: 'i', by: 'asha', createdAt: NOW, expiresAt: NOW + DAY * 0.6 }],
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
          storage: '31 GB of 40 GB',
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
        of={of(
          {
            copies: COPIES,
            total: COPIES.length,
            used: 33.4e9,
            limit: 40e9,
            converting: { used: 5400, limit: 21_600 },
            people: [
              { name: 'asha', bytes: 11.3e9 },
              { name: 'mira', bytes: 14.4e9 },
              { name: 'theo', bytes: 7.7e9 },
            ],
          },
          { copies: [], total: 0, used: 0, limit: 40e9, converting: null, people: [] },
        )}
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
              { id: '1', who: 'asha', did: 'closed the room Cartoons', when: '21:40', day: 'Today' },
              { id: '2', who: 'asha', did: 'made theo a trusted person', when: '18:02', day: 'Today' },
              { id: '3', who: 'asha', did: 'made an invite link', when: '09:15', day: 'Yesterday' },
            ],
          },
          { lines: [] },
        )}
      />
    );
  return <NotFound />;
}
