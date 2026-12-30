import type { Item, VideoCard } from '@sang/protocol';
import { heard, t } from '@sang/words';
import { ArrowUpToLine, Check, FileVideo, List, ListPlus, Play, Plus } from 'lucide-react';
import { useDeferredValue, useRef, useState } from 'react';
import { sentence } from '@/app/api.ts';
import { useSelect } from '@/app/useStore.ts';
import {
  Button,
  count,
  cx,
  Empty,
  Filters,
  MoreMenu,
  PageState,
  Pick,
  RowBones,
  SearchField,
  Sheet,
  Still,
  say,
  useMedia,
} from '@/ui';
import { kindOf } from '../library/pasted.ts';
import type { Player } from '../playback/player/player.ts';
import { itemOf, openLink } from './bring.ts';
import { useCatalogue } from './useCatalogue.ts';

/** Not one video but a list of them, by the look of its link. */
const LISTS = new Set(['drive-folder', 'youtube-list', 'zip']);
const LINK = /^https?:\/\/\S+\.\S+/i;

export interface AddVideosProps {
  open: boolean;
  /** They came to paste a link. */
  paste?: boolean;
  onClose: () => void;
  player: Player;
  /** The room, whose own playlists come first. */
  room?: string | undefined;
  alone?: boolean;
}

/** Finds something to watch: words, a link, a playlist, or a file on this device. */
export function AddVideos({ open, paste, onClose, player, room, alone }: AddVideosProps) {
  const [text, setText] = useState('');
  const [shelf, setShelf] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const link = LINK.test(text.trim());
  const many = link && LISTS.has(kindOf(text) ?? '');
  const mouse = useMedia('(pointer: fine)');
  const q = useDeferredValue(link ? '' : text);
  const { shelves, videos, whole } = useCatalogue({ open, room, shelf, q });
  const queue = useSelect(player.room, (r) => r.queue);
  const now = queue?.now ?? null;
  const waiting = new Set(queue?.items.map((i) => i.key));
  const name = shelves.find((s) => s.id === shelf)?.name;
  const plays = alone ? t('Play it now') : t('Play it now for everyone');

  // Without a connection nothing is sent, and the player says so.
  const add = (item: Item, first = false): boolean => {
    const sent = player.ask({ do: 'add', items: [item], ...(first ? { first } : {}) });
    if (sent)
      say(first ? t('Next: {title}', { title: item.title }) : t('In the queue: {title}', { title: item.title }));
    return sent;
  };
  /** Puts it on. From a playlist, the ones after it come next. */
  const play = (item: Item, from: readonly VideoCard[] = []): boolean => {
    const at = from.findIndex((v) => v.key === item.key);
    const rest = shelf && at >= 0 ? from.map(itemOf) : null;
    const queued = rest && {
      queue: { items: rest.slice(at + 1), earlier: rest.slice(0, at), ...(name ? { name } : {}) },
    };
    const sent = player.ask({ do: 'put', item, play: true, ...queued });
    if (sent) onClose();
    return sent;
  };

  async function takeLink(what: 'play' | 'add') {
    setBusy(true);
    try {
      const got = await openLink(text.trim());
      const [video] = got.videos;
      const [list] = got.playlists;
      if (video) {
        const sent = what === 'play' ? play(itemOf(video)) : add(itemOf(video));
        if (sent) setText(''); // or they press once more
      } else if (list) {
        setText('');
        setShelf(list.id);
      } else say(got.problems[0] ? heard(got.problems[0].text) : t('Sang can’t open that link'), { bad: true });
    } catch (error) {
      say(sentence(error), { bad: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    // On a phone the keys would cover the videos.
    <Sheet open={open} onClose={onClose} title={t('Add videos')} tall first={paste || mouse ? box : undefined}>
      <div className="pt-1">
        <SearchField label={t('Search, or paste a link')} value={text} onValue={setText} ref={box} />
      </div>
      {link ? (
        <div className="mt-4 flex flex-col gap-2">
          <Button look="main" wide icon={many ? List : Play} busy={busy} onClick={() => void takeLink('play')}>
            {many ? t('See what’s in it') : plays}
          </Button>
          {now && !many && (
            <Button wide icon={Plus} disabled={busy} onClick={() => void takeLink('add')}>
              {t('Add it to the queue')}
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="mt-3">
            <Filters>
              <Pick label={t('From')} value={shelf ?? ''} onChange={(e) => setShelf(e.target.value || null)}>
                <option value="">{t('All of yours')}</option>
                {shelves.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.videos})
                  </option>
                ))}
              </Pick>
              {!alone && (
                <Button small icon={FileVideo} onClick={() => file.current?.click()}>
                  {t('From this device')}
                </Button>
              )}
            </Filters>
            <input
              ref={file}
              type="file"
              accept="video/*,.mkv"
              aria-label={t('A film from this device')}
              className="hidden"
              onChange={(e) => {
                const chosen = e.target.files?.[0];
                e.target.value = '';
                if (!chosen) return;
                player.share(chosen);
                onClose();
              }}
            />
          </div>
          <PageState of={videos} skeleton={<RowBones n={6} />}>
            {(list) =>
              list.length ? (
                <>
                  {shelf && list[0] && (
                    <Button
                      look="main"
                      small
                      icon={Play}
                      className="mt-2"
                      onClick={() => play(itemOf(list[0] as VideoCard), list)}
                    >
                      {alone ? t('Play all') : t('Play all for everyone')}
                    </Button>
                  )}
                  <ul className="mt-2">
                    {list.map((video) => (
                      <VideoRow
                        key={video.key}
                        video={video}
                        state={now?.key === video.key ? 'on' : waiting.has(video.key) ? 'queued' : null}
                        nothingOn={!now}
                        plays={plays}
                        onAdd={(first) => add(itemOf(video), first)}
                        onPlay={() => play(itemOf(video), list)}
                      />
                    ))}
                  </ul>
                  {!whole && (
                    <p className="py-3 text-center text-muted text-small">
                      {t('The first {videos}. Search to find the others.', { videos: count(list.length, 'video') })}
                    </p>
                  )}
                </>
              ) : (
                <Empty title={q ? t('Nothing called “{q}”', { q }) : t('No videos here yet')}>
                  {t('Paste a link above to put one on.')}
                </Empty>
              )
            }
          </PageState>
        </>
      )}
    </Sheet>
  );
}

function VideoRow({
  video,
  state,
  nothingOn,
  plays,
  onAdd,
  onPlay,
}: {
  video: VideoCard;
  state: 'on' | 'queued' | null;
  nothingOn: boolean;
  /** What putting it on is called here. */
  plays: string;
  onAdd: (first: boolean) => void;
  onPlay: () => void;
}) {
  const { title, thumb, length, at, watched } = video;
  return (
    <li className="-mx-2 flex min-h-18 items-center gap-1 rounded-film px-2 mouse:hover:bg-raised">
      <button
        type="button"
        onClick={nothingOn ? onPlay : () => onAdd(false)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-field py-1.5 text-left"
      >
        <Still
          title={title}
          src={thumb}
          length={length}
          progress={length ? at / length : 0}
          watched={watched}
          bare
          size="row"
        />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-semibold text-label leading-5">{title}</span>
          <span className={cx('block truncate text-small', state ? 'text-accent-text' : 'text-muted')}>
            {state === 'on' ? t('Playing now') : state === 'queued' ? t('In the queue') : (video.folder ?? '')}
          </span>
        </span>
        <span className="sr-only">. {nothingOn ? plays : t('Add it to the queue')}</span>
        {!nothingOn &&
          (state === 'queued' ? (
            <Check size={20} aria-hidden className="shrink-0 text-accent-text" />
          ) : (
            <Plus size={20} aria-hidden className="shrink-0 text-muted" />
          ))}
      </button>
      <MoreMenu
        name={title}
        className="-mr-2"
        groups={[
          [
            { label: plays, icon: Play, onSelect: onPlay },
            !nothingOn && { label: t('Play it next'), icon: ArrowUpToLine, onSelect: () => onAdd(true) },
            !nothingOn && { label: t('Add to the queue'), icon: ListPlus, onSelect: () => onAdd(false) },
          ],
        ]}
      />
    </li>
  );
}
