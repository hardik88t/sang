import { createStore } from '@sang/kit';
import { t } from '@sang/words';
import {
  Captions as CaptionsIcon,
  Cast,
  Lock,
  Maximize,
  Minimize,
  PictureInPicture2,
  RectangleHorizontal,
  Settings2,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useSelect, useStore } from '@/app/useStore.ts';
import { Controls, FilmButton } from '@/screens/room/Controls.tsx';
import { useStage } from '@/screens/room/stage.ts';
import { clock as clockText, cx, say, useMedia } from '@/ui';
import type { TvState } from '../../cast/tv.ts';
import type { Playback } from '../playback.ts';
import type { Player } from '../player/player.ts';
import { saysSomething } from './Cover.tsx';
import { SeekBar } from './SeekBar.tsx';
import { Sound, type SoundButton } from './Sound.tsx';

export interface FilmControlsProps {
  playback: Playback;
  /** The room's own: call, queue, chat. Watching alone there's only the queue. */
  buttons?: ReactNode;
  soundButton?: SoundButton | undefined;
  /** Another device of theirs shows the film; this one only moves it. */
  remote?: boolean;
  /** The top reactions, along the line. */
  marks?: ReactNode;
  onFull: (on: boolean) => void;
}

function useTime({ player, look }: Playback, short: boolean): string {
  const now = useSelect(player.clock, (c) => Math.floor(c.time));
  const length = useSelect(player.clock, (c) => c.length);
  const live = useSelect(player.movie, (m) => m.live);
  const finding = useSelect(look, (l) => l.finding);
  const left = useSelect(look, (l) => l.left);
  if (live) return t('Live');
  const place = finding ?? now;
  const at = left && length ? `−${clockText(Math.floor(length) - place)}` : clockText(place);
  return length && !short ? `${at} / ${clockText(length)}` : at;
}

/** Puts captions on or off: the one they had, or the first. */
export function toggleCaptions({ captions }: Player, last: { id: string | null }) {
  const { on, list } = captions.state.get();
  if (on) {
    last.id = on;
    return captions.pick(null);
  }
  const back = list.find((c) => c.id === last.id) ?? list[0];
  if (back) captions.pick(back.id);
  else say(t('This film has no captions. Add your own in the film’s settings'));
}
const lastCaption = { id: null as string | null };

export async function pickTv(player: Player) {
  const { tv } = player;
  if (!tv) return;
  const { name, ready, found } = tv.state.get();
  if (name) tv.leave();
  else if (!ready || !found)
    say(
      t('No TV found. It needs Google Cast (a Chromecast, or a TV with it built in) and the same Wi-Fi as this device'),
    );
  else await tv.choose();
}

const noTv = createStore<TvState>({ ready: false, found: false, name: null });

/** Beside an open window a small phone has no room for these. They are in the film's settings too. */
const IF_ROOM = '[@container_(max-width:440px)]:hidden';

/** Everything along the film's lower edge. */
export function FilmControls({ playback, buttons, soundButton, remote, marks, onFull }: FilmControlsProps) {
  const { player, look } = playback;
  const { layout, side, setSide } = useStage();
  const { view } = useStore(player.room);
  const rate = view && view.rate !== 1 && !view.boost ? view.rate : null;
  const upright = layout === 'upright';
  const time = useTime(playback, layout === 'tall');
  const left = useSelect(look, (l) => l.left);
  const long = useSelect(player.clock, (c) => Boolean(c.length));
  const live = useSelect(player.movie, (m) => m.live);
  const pausedHere = useSelect(player.movie, (m) => m.pausedHere);
  const caption = useSelect(player.captions.state, (c) => c.on !== null);
  const captions = useSelect(player.captions.state, (c) => c.list.length > 0);
  const on = useSelect(player.movie, (m) => m.on);
  const covered = useSelect(player.movie, saysSomething);
  const tv = useStore(player.tv?.state ?? noTv);
  const locked = useSelect(look, (l) => l.locked);
  const setting = useSelect(look, (l) => l.settings !== null);
  const finger = useMedia('(pointer: coarse)');
  if (locked) return null;

  const wide = layout === 'wide';
  const full = layout === 'side' || layout === 'tall';
  const playing = Boolean(view?.playing) && !view?.over && !view?.hold && !pausedHere;
  return (
    <Controls
      playing={playing}
      over={Boolean(view?.over)}
      alone={playback.alone}
      covered={covered}
      onToggle={() => player.do({ do: 'toggle' })}
      time={time}
      turnTime={
        long && !live
          ? { label: left ? t('Show the time watched') : t('Show the time left'), turn: () => playback.setLeft(!left) }
          : undefined
      }
      seek={!upright && <SeekBar playback={playback} marks={marks} />}
      start={!remote && <Sound player={player} slider={wide} button={soundButton} />}
      beside={
        rate !== null && (
          <button
            type="button"
            aria-label={t('Playing at {rate}×. Back to normal, for everyone', { rate })}
            onClick={() => player.do({ do: 'rate', rate: 1 })}
            className={cx(
              'tap numbers h-7 shrink-0 rounded-full bg-film-shade px-2.5 font-semibold text-on-film text-small',
              upright && 'ml-2',
            )}
          >
            {rate}×
          </button>
        )
      }
      end={
        <>
          {buttons}
          {(tv.found || tv.name) && layout !== 'tall' && on !== 'youtube' && (
            <FilmButton
              label={tv.name ? t('Stop playing on {name}', { name: tv.name }) : t('Play on a TV')}
              icon={Cast}
              on={tv.name !== null}
              onClick={() => void pickTv(player)}
              className={IF_ROOM}
            />
          )}
          {captions && layout !== 'tall' && (
            <FilmButton
              label={t('Captions')}
              icon={CaptionsIcon}
              on={caption}
              onClick={() => toggleCaptions(player, lastCaption)}
              className={IF_ROOM}
            />
          )}
          <FilmButton
            label={t('Film settings')}
            icon={Settings2}
            on={setting}
            onClick={() => look.set({ settings: 'all' })}
          />
          {full && finger && (
            <FilmButton label={t('Lock the screen')} icon={Lock} onClick={() => look.set({ locked: true })} />
          )}
          {wide && on === 'video' && (
            <FilmButton
              label={t('Picture in picture')}
              icon={PictureInPicture2}
              onClick={() => void player.toggleSmall()}
            />
          )}
          {wide && (
            <FilmButton
              label={side ? t('Wide picture') : t('Show what’s beside the film')}
              icon={RectangleHorizontal}
              onClick={() => setSide(side ? null : playback.alone ? 'queue' : 'chat')}
            />
          )}
          <FilmButton
            ref={playback.corner}
            label={full ? t('Leave fullscreen') : t('Fullscreen')}
            icon={full ? Minimize : Maximize}
            onClick={() => onFull(!full)}
          />
        </>
      }
    />
  );
}
