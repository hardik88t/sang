import type { Native } from '@sang/bridge/web';
import { type ReactNode, useState } from 'react';
import { useSelect, useStore } from '@/app/useStore.ts';
import { filled } from '@/screens/room/layout.ts';
import type { FilmHead } from '@/screens/room/RoomBar.tsx';
import type { RoomFrameProps } from '@/screens/room/RoomFrame.tsx';
import { useStage } from '@/screens/room/stage.ts';
import { UpNext } from '@/screens/room/UpNext.tsx';
import { later, span, useBackLayer } from '@/ui';
import type { QueuePanelProps } from '../../queue/QueuePanel.tsx';
import { useCards } from '../../queue/useCards.ts';
import type { Playback } from '../playback.ts';
import { FilmControls } from './FilmControls.tsx';
import { useFilmNotice } from './FilmNotice.tsx';
import { FilmStage } from './FilmStage.tsx';
import { setFull } from './full.ts';
import { SeekBar } from './SeekBar.tsx';
import type { SoundButton } from './Sound.tsx';
import { useKeys } from './useKeys.ts';

// Behind a tap, so not in the way of the film's first second.
const FilmSettings = later(async () => (await import('./FilmSettings.tsx')).FilmSettings);
const KeysSheet = later(async () => (await import('./Keys.tsx')).KeysSheet);
const QueuePanel = later<QueuePanelProps & { open?: true }>(
  async () => (await import('../../queue/QueuePanel.tsx')).QueuePanel,
);
const AddVideos = later(async () => (await import('../../queue/AddVideos.tsx')).AddVideos);

export interface FilmOptions {
  playback: Playback;
  native: Native;
  /** The room's id, or nothing when watching alone. */
  room?: string | undefined;
  /** This account. */
  me: string;
  /** What stands there while nothing is on. `add` opens Add videos, `paste` with the cursor in its box. */
  empty: (add: () => void, paste: () => void) => ReactNode;
  onSmall: () => void;
  onSaveQueue?: (() => void) | undefined;
  /** What a room adds: its buttons, reactions along the line. */
  buttons?: ReactNode;
  soundButton?: SoundButton;
  marks?: ReactNode;
  /** In the film's place, while another device of theirs shows it. This one can still pause it and move it. */
  instead?: ReactNode;
  /** More rows for the film's settings. */
  settings?: ReactNode;
}

type Slots = Pick<
  RoomFrameProps,
  'film' | 'running' | 'busy' | 'queued' | 'stage' | 'controls' | 'notice' | 'next' | 'onToggle'
>;

/** The film's share of `RoomFrame`: spread it, and put `queue`, `over` and `sheets` in their places. */
export function useFilm(o: FilmOptions): {
  slots: Slots;
  queue: ReactNode;
  /** The film's line on an upright phone. It's always there, so it lies over the controls. */
  over: ReactNode;
  /** Beside the frame: what opens over the page. */
  sheets: ReactNode;
  addVideos: () => void;
} {
  const { playback, native } = o;
  const { player, look, alone } = playback;
  const { view, film, queue } = useStore(player.room);
  const opening = view?.opening ?? null;
  const busy = useSelect(look, (l) => l.settings !== null || l.keys || l.finding !== null);
  const pausedHere = useSelect(player.movie, (m) => m.pausedHere || m.stage === 'failed');
  const notice = useFilmNotice(playback);
  const cards = useCards(queue, o.room);
  const [adding, setAdding] = useState<'look' | 'paste' | null>(null);
  const add = () => setAdding('look');
  const full = (on: boolean) => {
    const picture = player.picture();
    void setFull(native, on, picture && picture.height > picture.width ? 'portrait' : 'landscape');
  };

  const now = queue?.now;
  const facts = [
    view?.length ? span(view.length) : null,
    now && !alone ? (now.by.account === o.me ? 'added by you' : `added by ${now.by.name}`) : null,
  ].filter(Boolean);
  const head: FilmHead | null = film
    ? { title: film.title, ...(facts.length ? { facts: facts.join(' · ') } : {}) }
    : opening
      ? { title: opening.title }
      : null;
  return {
    slots: {
      film: head,
      running: Boolean(view?.running) && !pausedHere,
      busy: busy || adding !== null,
      queued: queue?.items.length ?? 0,
      stage:
        (film || opening) && o.instead ? (
          o.instead
        ) : (
          <FilmStage
            playback={playback}
            empty={o.empty(add, () => setAdding('paste'))}
            said={notice !== null}
            onFull={full}
            onSmall={o.onSmall}
            onPick={add}
            keys={<Keys playback={playback} onFull={full} onSmall={o.onSmall} onAdd={add} />}
          />
        ),
      controls: film && (
        <FilmControls
          playback={playback}
          buttons={o.buttons}
          soundButton={o.soundButton}
          remote={Boolean(o.instead)}
          marks={o.marks}
          onFull={full}
        />
      ),
      notice,
      next: queue && queue.items.length > 0 && (
        <UpNext
          films={queue.items.slice(0, 3).map((i) => ({
            id: i.id,
            title: i.title,
            poster: cards.get(i.key)?.thumb ?? null,
          }))}
          onPlay={(id) => player.ask({ do: 'jump', item: id })}
        />
      ),
      onToggle: () => player.do({ do: 'toggle' }),
    },
    queue: <QueuePanel player={player} me={o.me} alone={alone} cards={cards} onAdd={add} onSave={o.onSaveQueue} />,
    over: film && <Seam playback={playback} marks={o.marks} />,
    sheets: (
      <>
        <FilmSettings
          open={useSelect(look, (l) => l.settings !== null)}
          onClose={() => look.set({ settings: null })}
          playback={playback}
          more={o.settings}
        />
        <KeysSheet open={useSelect(look, (l) => l.keys)} onClose={() => look.set({ keys: false })} />
        <AddVideos
          open={adding !== null}
          paste={adding === 'paste'}
          onClose={() => setAdding(null)}
          player={player}
          room={o.room}
          alone={alone}
        />
      </>
    ),
    addVideos: add,
  };
}

/** The parts that need to know how the room lies: they have to stand inside the frame. */
function Keys({
  playback,
  onFull,
  onSmall,
  onAdd,
}: {
  playback: Playback;
  onFull: (on: boolean) => void;
  onSmall: () => void;
  onAdd: () => void;
}) {
  useKeys(playback, { full: onFull, small: onSmall, add: onAdd });
  const { layout } = useStage();
  useBackLayer(useStore(filled) && (layout === 'side' || layout === 'tall'), () => onFull(false));
  return null;
}

function Seam({ playback, marks }: { playback: Playback; marks: ReactNode }) {
  const { layout, awake } = useStage();
  if (layout !== 'upright') return null;
  return (
    <div data-awake={awake || undefined} className="group/film absolute inset-x-0 -bottom-2">
      <SeekBar playback={playback} seam marks={marks} />
    </div>
  );
}
