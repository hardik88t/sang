import type { PlaylistDetails, VideoCard } from '@sang/protocol';
import { t } from '@sang/words';
import {
  Bookmark,
  CheckCheck,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  Link2Off,
  ListMinus,
  ListPlus,
  Pencil,
  Share2,
  Sofa,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { sentence } from '@/app/api.ts';
import type { useGo } from '@/app/go.ts';
import { queryClient } from '@/app/queries.ts';
import { shareLink } from '@/app/share.ts';
import type { Sheets } from '@/shell/sheets.ts';
import { type FilmView, LEVEL, type MenuGroups, say } from '@/ui';
import type { AllHere } from '../downloads/here.ts';
import { canDownload, deleteLine, downloadLine, fileLine } from '../downloads/menu.ts';
import { change } from './doIt.ts';
import { sharedAt, videoAt } from './places.ts';
import { videoQuery } from './queries.ts';

/** Where the menus are, and what they need to do their work. */
export interface Around {
  sheets: Sheets;
  go: ReturnType<typeof useGo>;
  /** They run this Sang. */
  admin: boolean;
  /** Which of their films are on this device. */
  here: AllHere;
  /** The list it's shown in. */
  list?: 'history' | 'going';
  /** Or the playlist, when they may change it. */
  playlist?: PlaylistDetails | undefined;
}

/** What ⋮ offers for the video a card shows. Where it is comes first, what can't be taken back last. */
export function filmMenu(videos: Iterable<VideoCard>, around: Around): (film: FilmView) => MenuGroups {
  const known = new Map(Array.from(videos, (video) => [video.key, video]));
  return ({ id }) => {
    const video = known.get(id);
    return video ? videoMenu(video, around) : [];
  };
}

function videoMenu(video: VideoCard, { sheets, go, admin, list, playlist, ...around }: Around): MenuGroups {
  const { key, title, site, mine, by, watched, visibility } = video;
  const forget = list && {
    label: list === 'history' ? t('Remove from history') : t('Take off Continue'),
    icon: X,
    note: t('Sang forgets how far you got'),
    onSelect: () => void change((it) => it.forgetPlayed([key])),
  };
  const here = around.here[key];
  if (video.closed) return [[fileLine(video, here)], [forget, deleteLine(video, here)]];
  return [
    [
      { label: t('Details'), icon: Info, onSelect: () => go(videoAt(key)) },
      {
        label: t('Watch in a room'),
        icon: Sofa,
        onSelect: () => sheets.open({ is: 'intoRoom', bring: { title, what: { add: key } } }),
      },
      {
        label: t('Save to playlist'),
        icon: ListPlus,
        onSelect: () => sheets.open({ is: 'save', saving: { title, keys: [key] } }),
      },
      {
        label: watched ? t('Not watched') : t('Watched'),
        icon: watched ? Undo2 : CheckCheck,
        onSelect: () => void change((it) => it.markWatched([key], !watched)),
      },
    ],
    [
      canDownload(video) && downloadLine(video, here),
      fileLine(video, here),
      site !== 'youtube' &&
        site !== 'sang' && {
          label: t('Keep a copy in Sang'),
          icon: Bookmark,
          note: t('So it plays even if the link stops'),
          onSelect: () => void change((it) => it.keepCopy(key)),
        },
    ],
    [
      mine && { label: t('Rename'), icon: Pencil, onSelect: () => sheets.open({ is: 'renameVideo', video }) },
      mine && {
        label: t('Who can see it'),
        icon: LEVEL[visibility ?? 'private'].icon,
        onSelect: () => sheets.open({ is: 'videoLevel', video }),
      },
      visibility &&
        visibility !== 'private' && {
          label: t('Share'),
          icon: Share2,
          onSelect: () => void shareIt(title, async () => (await queryClient.fetchQuery(videoQuery(key))).share),
        },
    ],
    [
      playlist && {
        label: video.hidden ? t('Show to others') : t('Hide from others'),
        icon: video.hidden ? Eye : EyeOff,
        onSelect: () => void change((it) => it.hideVideos(playlist.id, [key], !video.hidden)),
      },
      playlist &&
        !playlist.follows && {
          label: t('Take out of {name}', { name: playlist.name }),
          icon: ListMinus,
          onSelect: () => void change((it) => it.takeOut(playlist, [key])),
        },
      forget,
      by !== null &&
        visibility === 'unlisted' && {
          label: t('Take off my list'),
          icon: X,
          note: t('Its link opens it again'),
          onSelect: () => void change((it) => it.takeOffShared([video])),
        },
      deleteLine(video, here),
      mine && {
        label: t('Remove from Library'),
        icon: Trash2,
        danger: true,
        onSelect: () => sheets.open({ is: 'removeVideos', from: 'library', keys: [key], title }),
      },
      by !== null &&
        admin && {
          label: t('Remove it from {by}’s Library', { by }),
          icon: Trash2,
          danger: true,
          onSelect: () => sheets.open({ is: 'removeVideos', from: { by }, keys: [key], title }),
        },
    ],
  ];
}

export interface PlaylistActs {
  onNewLink: () => void;
  onForget: () => void;
  onDeleted: () => void;
}
/** The same for a playlist, on its own page. */
export function playlistMenu(list: PlaylistDetails, { sheets }: Around, act: PlaylistActs): MenuGroups {
  const { id, name, role, share } = list;
  const owner = role === 'owner';
  const manages = role !== 'guest';
  const page = list.source?.page ?? null;
  return [
    [
      {
        label: t('Watch in a room'),
        icon: Sofa,
        disabled: !list.videos,
        onSelect: () => sheets.open({ is: 'intoRoom', bring: { title: name, what: { playlist: id } } }),
      },
      {
        label: t('Save all to a playlist'),
        icon: ListPlus,
        disabled: !list.videos,
        onSelect: () => sheets.open({ is: 'save', saving: { title: name, playlist: id } }),
      },
      list.follows !== 'youtube_playlist' && {
        label: t('Keep copies in Sang'),
        icon: Bookmark,
        note: t('So they play even if their links stop'),
        disabled: !list.videos,
        onSelect: () => void change((it) => it.keepCopies(id)),
      },
      page !== null && {
        label: list.follows === 'youtube_playlist' ? t('Open on YouTube') : t('Open in Google Drive'),
        icon: ExternalLink,
        onSelect: () => void window.open(page, '_blank', 'noopener'),
      },
    ],
    [
      manages && { label: t('Rename'), icon: Pencil, onSelect: () => sheets.open({ is: 'renamePlaylist', list }) },
      owner && {
        label: t('Who can see it'),
        icon: LEVEL[list.visibility].icon,
        onSelect: () => sheets.open({ is: 'playlistLevel', list }),
      },
      share !== null &&
        list.visibility !== 'private' && {
          label: t('Share'),
          icon: Share2,
          onSelect: () => void shareIt(name, async () => share),
        },
      owner &&
        list.visibility !== 'private' && {
          label: t('Make a new link'),
          icon: Link2Off,
          note: t('The old one stops working'),
          onSelect: act.onNewLink,
        },
    ],
    [
      !manages &&
        list.visibility === 'unlisted' && {
          label: t('Take off my list'),
          icon: X,
          note: t('Its link opens it again'),
          onSelect: act.onForget,
        },
      manages && {
        label: t('Delete playlist'),
        icon: Trash2,
        danger: true,
        onSelect: () => sheets.open({ is: 'deletePlaylist', list, done: act.onDeleted }),
      },
    ],
  ];
}

async function shareIt(name: string, find: () => Promise<string | null>) {
  try {
    const share = await find();
    if (share) await shareLink(name, sharedAt(share), t('Link copied'));
  } catch (error) {
    say(sentence(error), { bad: true });
  }
}
