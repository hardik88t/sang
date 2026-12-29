import { MOST_IN_PLAYLIST, routes } from '@sang/protocol';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ask as query, sentence } from '@/app/api.ts';
import { useGo } from '@/app/go.ts';
import { queryClient } from '@/app/queries.ts';
import { shareLink } from '@/app/share.ts';
import { forgetPlayed, removeSound, removeVideos } from '@/features/library/changes.ts';
import { playlistAt, roomWith, sharedAt } from '@/features/library/places.ts';
import { editVideos, playlistQuery, refresh, videoQuery } from '@/features/library/queries.ts';
import { FOLLOWS } from '@/features/library/view.ts';
import { RoomSheet } from '@/screens/library/RoomSheet.tsx';
import { LevelSheet, NewPlaylistSheet, RenameSheet, SaveToSheet } from '@/screens/library/Sheets.tsx';
import { useRooms } from '@/screens/rooms/useRooms.ts';
import { ButtonLink, Confirm, count, type Level, Sheet, say } from '@/ui';
import type { LibraryAsk, Saving, SheetAsk } from './sheets.ts';

const { library, playlists } = routes;

interface Host<K extends LibraryAsk['is'] = LibraryAsk['is']> {
  ask: Extract<LibraryAsk, { is: K }>;
  open: boolean;
  onClose: () => void;
  onOpen: (ask: SheetAsk) => void;
}
const textOf = (error: Error | null) => (error ? sentence(error) : null);

/** What can be done with the things of the Library, from any page. */
export function LibrarySheets(host: Host) {
  const { ask } = host;
  switch (ask.is) {
    case 'intoRoom':
      return <IntoRoom {...host} ask={ask} />;
    case 'save':
      return <Save {...host} ask={ask} />;
    case 'newPlaylist':
      return <NewPlaylist {...host} ask={ask} />;
    case 'renameVideo':
      return <RenameVideo {...host} ask={ask} />;
    case 'videoLevel':
      return <VideoLevel {...host} ask={ask} />;
    case 'removeVideos':
      return <RemoveVideos {...host} ask={ask} />;
    case 'removeSound':
      return <RemoveSound {...host} ask={ask} />;
    case 'renamePlaylist':
      return <RenamePlaylist {...host} ask={ask} />;
    case 'playlistLevel':
      return <PlaylistLevel {...host} ask={ask} />;
    case 'deletePlaylist':
      return <DeletePlaylist {...host} ask={ask} />;
  }
}

function IntoRoom({ ask: { bring }, open, onClose, onOpen }: Host<'intoRoom'>) {
  const rooms = useRooms().data ?? [];
  return (
    <RoomSheet
      open={open}
      onClose={onClose}
      what={bring.title}
      rooms={rooms.map((room) => ({ ...room, href: roomWith(room.id, bring.what) }))}
      onNew={() => onOpen({ is: 'newRoom', bring })}
    />
  );
}

/** Puts videos, or all of another playlist, into one. */
const putInto = (id: string, saving: Saving) =>
  api(playlists.put, { id, ...('keys' in saving ? { keys: [...saving.keys] } : { playlist: saving.playlist }) });

/** Of a room's queue, someone may only see what others brought, not keep it. */
const notKept = (n: number) =>
  `${count(n, 'video')} couldn’t be saved: only whoever brought ${n > 1 ? 'them' : 'it'} can`;

function Save({ ask: { saving }, open, onClose, onOpen }: Host<'save'>) {
  const keys = 'keys' in saving ? saving.keys : [];
  const lists = useQuery(query(playlists.list, keys.length ? { with: keys.join(',') } : {}));
  /** What was ticked here, before the list says so. */
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const toggle = useMutation({
    mutationFn: async ({ id, on }: { id: string; on: boolean }) => {
      if (!on) return void (await api(playlists.takeOut, { id, keys: [...keys] }));
      const { added, already, left } = await putInto(id, saving);
      const closed = keys.length - added - already - left;
      if (closed > 0) say(notKept(closed));
      if (left) throw new Error(`${count(left, 'video')} didn’t fit: a playlist holds up to ${MOST_IN_PLAYLIST}`);
    },
    onMutate: ({ id, on }) => setTicked((now) => ({ ...now, [id]: on })),
    onError: (_error, { id, on }) => setTicked((now) => ({ ...now, [id]: !on })),
    onSettled: refresh,
  });
  const has = (id: string, inIt: number) => {
    const on = ticked[id];
    if (on !== undefined) return on ? 'all' : 'none';
    return inIt === 0 ? 'none' : inIt >= keys.length ? 'all' : 'some';
  };
  const own = (lists.data?.playlists ?? []).filter((list) => list.mine && !list.follows);
  const problem = toggle.error ?? lists.error;
  return (
    <SaveToSheet
      open={open}
      onClose={onClose}
      what={saving.title}
      lists={own
        .filter((list) => !('playlist' in saving) || list.id !== saving.playlist)
        .map(({ id, name, videos, visibility, has: inIt }) => ({
          id,
          name,
          videos,
          level: visibility,
          has: has(id, inIt),
          full: videos >= MOST_IN_PLAYLIST,
        }))}
      error={problem instanceof Error ? (problem.message ?? sentence(problem)) : null}
      onToggle={(id, on) => toggle.mutate({ id, on })}
      onNew={() => onOpen({ is: 'newPlaylist', saving })}
    />
  );
}

function NewPlaylist({ ask: { saving }, open, onClose }: Host<'newPlaylist'>) {
  const go = useGo();
  const create = useMutation({
    mutationFn: async ({ name, visibility }: { name: string; visibility: Level }) => {
      const keys = saving && 'keys' in saving ? [...saving.keys] : undefined;
      const made = await api(playlists.create, { name, visibility, ...(keys ? { keys } : {}) });
      if (saving && 'playlist' in saving) await putInto(made.id, saving);
      return made;
    },
    onSuccess: ({ id, name, videos }) => {
      refresh();
      onClose();
      const closed = saving && 'keys' in saving ? saving.keys.length - videos : 0;
      if (saving)
        say(`Saved to ${name}${closed > 0 ? `. ${notKept(closed)}` : ''}`, {
          action: { label: 'Open', onClick: () => go(playlistAt(id)) },
        });
      else go(playlistAt(id));
    },
  });
  return (
    <NewPlaylistSheet
      open={open}
      onClose={onClose}
      busy={create.isPending}
      error={textOf(create.error)}
      onCreate={(name, visibility) => create.mutate({ name, visibility })}
      {...(saving ? { saving: `With ${saving.title}` } : {})}
    />
  );
}

function RenameVideo({ ask: { video }, open, onClose }: Host<'renameVideo'>) {
  const rename = useMutation({
    mutationFn: (title: string) => api(library.change, { key: video.key, title: title || null }),
    onSuccess: ({ title }) => {
      editVideos([video.key], (one) => ({ ...one, title }));
      refresh();
      onClose();
    },
  });
  return (
    <RenameSheet
      open={open}
      onClose={onClose}
      title="Rename this video"
      name={video.title}
      note="Only its name in Sang. Leave it empty for the one it came with."
      max={120}
      mayBeEmpty
      busy={rename.isPending}
      error={textOf(rename.error)}
      onSave={(title) => rename.mutate(title)}
    />
  );
}

function VideoLevel({ ask: { video }, open, onClose }: Host<'videoLevel'>) {
  const { data } = useQuery(videoQuery(video.key));
  const change = useMutation({
    mutationFn: (visibility: Level) => api(library.change, { key: video.key, visibility }),
    onSuccess: (now) => {
      queryClient.setQueryData(videoQuery(video.key).queryKey, now);
      editVideos([video.key], (one) => ({ ...one, visibility: now.visibility }));
      refresh();
    },
  });
  if (data?.levelFrom) {
    const list = data.playlists.find((one) => one.mine && one.name === data.levelFrom);
    return (
      <Sheet
        open={open}
        onClose={onClose}
        title="Who can see this"
        note={`It’s in ${data.levelFrom}, so whoever sees the playlist sees it. Change it there.`}
        actions={list && <ButtonLink href={playlistAt(list.id)}>Open {list.name}</ButtonLink>}
      />
    );
  }
  const share = data?.share;
  return (
    <LevelSheet
      open={open}
      onClose={onClose}
      of="video"
      level={(change.isPending ? change.variables : data?.visibility) ?? video.visibility ?? 'private'}
      error={textOf(change.error)}
      onLevel={(level) => change.mutate(level)}
      onCopy={() => share && void shareLink(video.title, sharedAt(share), 'Link copied')}
      {...(share ? { link: sharedAt(share) } : {})}
    />
  );
}

function RemoveVideos({ ask: { keys, title, from, done }, open, onClose }: Host<'removeVideos'>) {
  const by = typeof from === 'object' ? from.by : undefined;
  const remove = async () => {
    onClose();
    if (await (from === 'history' ? forgetPlayed(keys) : removeVideos(keys, by))) done?.();
  };
  if (from === 'history')
    return (
      <Confirm
        open={open}
        title={`Remove ${title} from your history?`}
        verb="Remove"
        onClose={onClose}
        onConfirm={() => void remove()}
      >
        Sang forgets how far you got in them. The videos stay in your Library.
      </Confirm>
    );
  const them = keys.length > 1 ? 'them' : 'it';
  return (
    <Confirm
      open={open}
      title={by ? `Remove what ${by} shared?` : `Remove ${title} from your Library?`}
      verb="Remove"
      onClose={onClose}
      onConfirm={() => void remove()}
    >
      {by
        ? `${title} goes out of ${by}’s Library and playlists, so nobody sees ${them} there any more.`
        : `Also out of your playlists and your history, and sound tracks you added to ${them} go too. The ${keys.length > 1 ? 'videos themselves stay' : 'video itself stays'} where ${keys.length > 1 ? 'they are' : 'it is'}.`}
    </Confirm>
  );
}

function RemoveSound({ ask: { id, label }, open, onClose }: Host<'removeSound'>) {
  const remove = () => {
    onClose();
    void removeSound(id);
  };
  return (
    <Confirm open={open} title={`Remove ${label}?`} verb="Remove" onClose={onClose} onConfirm={remove}>
      The file is deleted from Sang, so nobody hears it any more. To have it back you’d add it again.
    </Confirm>
  );
}

function RenamePlaylist({ ask: { list }, open, onClose }: Host<'renamePlaylist'>) {
  const rename = useMutation({
    mutationFn: (name: string) => api(playlists.change, { id: list.id, name }),
    onSuccess: (now) => {
      queryClient.setQueryData(playlistQuery(list.id).queryKey, now);
      refresh();
      onClose();
    },
  });
  return (
    <RenameSheet
      open={open}
      onClose={onClose}
      title="Rename this playlist"
      name={list.name}
      note="Its link stays the same."
      max={40}
      busy={rename.isPending}
      error={textOf(rename.error)}
      onSave={(name) => rename.mutate(name)}
    />
  );
}

function PlaylistLevel({ ask: { list }, open, onClose }: Host<'playlistLevel'>) {
  const { data } = useQuery(playlistQuery(list.id));
  const change = useMutation({
    mutationFn: (visibility: Level) => api(playlists.change, { id: list.id, visibility }),
    onSuccess: (now) => {
      queryClient.setQueryData(playlistQuery(list.id).queryKey, now);
      refresh();
    },
  });
  const share = data?.share;
  return (
    <LevelSheet
      open={open}
      onClose={onClose}
      of="playlist"
      level={(change.isPending ? change.variables : data?.visibility) ?? list.visibility}
      error={textOf(change.error)}
      onLevel={(level) => change.mutate(level)}
      onCopy={() => share && void shareLink(list.name, sharedAt(share), 'Playlist link copied')}
      {...(share ? { link: sharedAt(share) } : {})}
    />
  );
}

function DeletePlaylist({ ask: { list, done }, open, onClose }: Host<'deletePlaylist'>) {
  const remove = useMutation({
    mutationFn: () => api(playlists.remove, { id: list.id }),
    onSuccess: () => {
      refresh();
      onClose();
      done?.();
    },
    onError: (error) => say(sentence(error), { bad: true }),
  });
  return (
    <Confirm
      open={open}
      title={`Delete ${list.name}?`}
      verb="Delete playlist"
      busy={remove.isPending}
      onClose={onClose}
      onConfirm={() => remove.mutate()}
    >
      {list.follows ? `Nothing changes in its ${FOLLOWS[list.follows]}.` : 'Its videos stay in your Library.'}
      {list.visibility !== 'private' && ' It also goes from the pages of everyone who has it.'}
    </Confirm>
  );
}
