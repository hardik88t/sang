import type { Native } from '@sang/bridge/web';
import { t } from '@sang/words';
import { type ReactNode, useState } from 'react';
import { useSelect, useStore } from '@/app/useStore.ts';
import { filled } from '@/screens/room/layout.ts';
import type { RoomDoings } from '@/screens/room/menu.ts';
import type { FilmHead } from '@/screens/room/RoomBar.tsx';
import type { RoomFrameProps } from '@/screens/room/RoomFrame.tsx';
import { useStage } from '@/screens/room/stage.ts';
import { UpNext } from '@/screens/room/UpNext.tsx';
import type { Saving } from '@/shell/sheets.ts';
import { count, later, span, useBackLayer } from '@/ui';
import { keepable, rowsOf } from '../../queue/order.ts';
import type { QueueActionsProps, QueuePanelProps } from '../../queue/QueuePanel.tsx';
import { useCards } from '../../queue/useCards.ts';
import type { Playback } from '../playback.ts';
import { FilmControls } from './FilmControls.tsx';
import { useFilmNotice } from './FilmNotice.tsx';
import { FilmStage } from './FilmStage.tsx';
import { setFull } from './full.ts';
import { OnDevice } from './OnDevice.tsx';
import { SeekBar } from './SeekBar.tsx';
import type { SoundButton } from './Sound.tsx';
import { useFilmMenu } from './useFilmMenu.ts';
import { useKeys } from './useKeys.ts';

// Behind a tap, so not in the way of the film's first second.
const FilmSettings = later(async () => (await import('./FilmSettings.tsx')).FilmSettings);
const KeysSheet = later(async () => (await import('./Keys.tsx')).KeysSheet);
const QueuePanel = later<QueuePanelProps & { open?: true }>(
  async () => (await import('../../queue/QueuePanel.tsx')).QueuePanel,
);
const QueueActions = later<QueueActionsProps & { open?: true }>(
  async () => (await import('../../queue/QueuePanel.tsx')).QueueActions,
);
const AddVideos = later(async () => (await import('../../queue/AddVideos.tsx')).AddVideos);
const SettingsHere = later(async () => (await import('@/screens/you/SettingsHere.tsx')).SettingsHere);
const SaveSheets = later(async () => (await import('@/shell/SaveSheets.tsx')).SaveSheets);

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
  /** What a room adds: its buttons, reactions along the line. */
  buttons?: ReactNode;
  soundButton?: SoundButton;
  marks?: ReactNode;
  /** In the film's place, while another device of theirs shows it. This one can still pause it and move it. */
  instead?: ReactNode;
}

type Slots = Pick<
  RoomFrameProps,
  | 'film'
  | 'filmMenu'
  | 'locked'
  | 'onDevice'
  | 'running'
  | 'busy'
  | 'queued'
  | 'place'
  | 'stage'
  | 'controls'
  | 'notice'
  | 'next'
  | 'onToggle'
>;

/** The film's share of `RoomFrame`: spread it, and put `queue`, `over` and `sheets` in their places. */
export function useFilm(o: FilmOptions): {
  slots: Slots;
  queue: ReactNode;
  /** Beside the queue's name. */
  queueActions: ReactNode;
  /** The film's line on an upright phone. It's always there, so it lies over the controls. */
  over: ReactNode;
  /** Beside the frame: what opens over the page. */
  sheets: ReactNode;
  /** For the page's menu. What can't be done just now is undefined. */
  does: { addVideos: () => void } & Pick<RoomDoings, 'playLink' | 'saveQueue' | 'sleep'> & { settings: () => void };
} {
  const { playback, native } = o;
  const { player, look, alone } = playback;
  const { view, film, queue } = useStore(player.room);
  const opening = view?.opening ?? null;
  const busy = useSelect(look, (l) => l.settings !== null || l.keys || l.finding !== null);
  const locked = useSelect(look, (l) => l.locked);
  const pausedHere = useSelect(player.movie, (m) => m.pausedHere || m.stage === 'failed');
  const notice = useFilmNotice(playback);
  const cards = useCards(queue, o.room);
  const [adding, setAdding] = useState<'look' | 'paste' | null>(null);
  const add = () => setAdding('look');
  const paste = () => setAdding('paste');
  /** Those that aren't about the film. */
  const [setting, setSetting] = useState(false);
  /** As it was when they asked: the room goes on meanwhile. `n`: each time is a new one. */
  const [saving, setSaving] = useState<{ n: number; open: boolean; saving: Saving } | null>(null);
  const save = (what: Saving) => setSaving((was) => ({ n: (was?.n ?? 0) + 1, open: true, saving: what }));
  const filmMenu = useFilmMenu(player, o.room, save);
  const { keys, left } = queue ? keepable(queue) : { keys: [], left: 0 };
  const saveQueue = keys.length
    ? () =>
        save({
          keys,
          title: [count(keys.length, 'video'), ...(left ? [t('The one from a device can’t be saved')] : [])].join('. '),
        })
    : undefined;
  const full = (on: boolean) => {
    const picture = player.picture();
    void setFull(native, on, picture && picture.height > picture.width ? 'portrait' : 'landscape');
  };

  const now = queue?.now;
  const facts = [
    view?.length ? span(view.length) : null,
    now && !alone ? (now.by.account === o.me ? t('added by you') : t('added by {name}', { name: now.by.name })) : null,
  ].filter(Boolean);
  const head: FilmHead | null = film
    ? { title: film.title, ...(facts.length ? { facts: facts.join(' · ') } : {}) }
    : opening
      ? { title: opening.title }
      : null;
  return {
    slots: {
      film: head,
      filmMenu,
      locked,
      onDevice: film && <OnDevice player={player} />,
      running: Boolean(view?.running) && !pausedHere,
      busy: busy || adding !== null,
      queued: queue?.items.length ?? 0,
      place: {
        at: now ? (queue?.earlier.length ?? 0) + 1 : 0,
        of: queue ? rowsOf(queue).length : 0,
        name: queue?.name,
      },
      stage:
        (film || opening) && o.instead ? (
          o.instead
        ) : (
          <FilmStage
            playback={playback}
            empty={o.empty(add, paste)}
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
    queue: <QueuePanel player={player} me={o.me} alone={alone} cards={cards} />,
    queueActions: <QueueActions player={player} onAdd={add} onSave={saveQueue} />,
    over: film && <Seam playback={playback} marks={o.marks} />,
    sheets: (
      <>
        <FilmSettings
          open={useSelect(look, (l) => l.settings !== null)}
          onClose={() => look.set({ settings: null })}
          playback={playback}
          onMore={() => {
            look.set({ settings: null });
            setSetting(true);
          }}
        />
        <SettingsHere open={setting} onClose={() => setSetting(false)} />
        <KeysSheet open={useSelect(look, (l) => l.keys)} onClose={() => look.set({ keys: false })} />
        <AddVideos
          open={adding !== null}
          paste={adding === 'paste'}
          onClose={() => setAdding(null)}
          player={player}
          room={o.room}
          alone={alone}
        />
        {saving && (
          <SaveSheets
            key={saving.n}
            open={saving.open}
            onClose={() => setSaving({ ...saving, open: false })}
            saving={saving.saving}
          />
        )}
      </>
    ),
    does: {
      addVideos: add,
      playLink: paste,
      saveQueue,
      settings: () => setSetting(true),
      sleep: film ? () => look.set({ settings: 'sleep' }) : undefined,
    },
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
