import { type Phrase, t } from '@sang/words';
import {
  AudioLines,
  Bluetooth,
  Captions,
  Cast,
  Gauge,
  Keyboard,
  Moon,
  Ratio,
  Settings,
  SignalHigh,
  TypeOutline,
  Upload,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { useStore } from '@/app/useStore.ts';
import { Button, ChoiceList, LinkRow, type Option, Rows, Sheet, say, useMedia } from '@/ui';
import { FIT } from '../hands/gestures.ts';
import { CAPTION_SIZES, type CaptionSize, type Playback, type SettingsStep } from '../playback.ts';
import { SLEEP_MINUTES, type SleepChoice } from '../player/sleep.ts';
import { pickTv } from './FilmControls.tsx';
import { Late, Speed } from './settings-steps.tsx';

const TITLES: Record<SettingsStep, Phrase> = {
  all: 'Film settings',
  speed: 'Playback speed',
  captions: 'Captions',
  size: 'Caption size',
  sound: 'Sound track',
  quality: 'Picture quality',
  sleep: 'Sleep timer',
  late: 'Bluetooth delay',
};
const NOTES: Partial<Record<SettingsStep, Phrase>> = {
  sound: 'Only you hear it. The others keep theirs.',
  size: 'Only on this device.',
  sleep: 'Pauses the film for everyone.',
  late: 'Bluetooth headphones sound a moment late. If you hear things after the others do, this device starts that much earlier.',
};
const SIZE_WORDS: Record<CaptionSize, Phrase> = {
  small: 'Small',
  normal: 'Normal',
  large: 'Large',
  huge: 'Extra large',
};
const seconds = (s: number) => `${s > 0 ? '+' : '−'}${t('{n} s', { n: Math.abs(s).toFixed(1) })}`;
const sleepWords = (choice: SleepChoice, left: number | null) =>
  choice === null
    ? t('Off')
    : choice === 'end'
      ? t('At the end of the film')
      : t('{left} min left', { left: left ?? 0 });

/** A file of their own for this film. It stays on this device. */
function OwnFile({ label, accept, onFile }: { label: string; accept: string; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button wide icon={Upload} onClick={() => input.current?.click()} className="mt-4">
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        accept={accept}
        aria-label={label}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
    </>
  );
}

/** Something that comes too early or too late, by its own delay. */
function Delay({ value, onChange }: { value: number; onChange: (to: number) => void }) {
  const by = (secs: number) => (
    <Button small onClick={() => onChange(Math.round((value + secs) * 10) / 10)}>
      {seconds(secs)}
    </Button>
  );
  return (
    <div className="mt-4">
      <p className="mb-2 text-label text-muted">
        {value ? t('{time} from its own time', { time: seconds(value) }) : t('Out of step?')}
      </p>
      <div className="flex flex-wrap gap-2">
        {by(-0.5)}
        {by(-0.1)}
        {by(0.1)}
        {by(0.5)}
        {value !== 0 && (
          <Button small look="quiet" onClick={() => onChange(0)}>
            {t('Reset')}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Everything one can set for the film. `onMore`: opens what one can set for the rest. */
export function FilmSettings({
  open,
  onClose,
  playback,
  onMore,
}: {
  open: boolean;
  onClose: () => void;
  playback: Playback;
  onMore: () => void;
}) {
  const { player, look } = playback;
  const { settings: step, captionSize, fill, zoom } = useStore(look);
  const { view } = useStore(player.room);
  const movie = useStore(player.movie);
  const captions = useStore(player.captions.state);
  const sounds = useStore(player.sounds.state);
  const sleep = useStore(player.sleep.state);
  const finger = useMedia('(pointer: coarse)');
  const show = (to: SettingsStep) => look.set({ settings: to });
  useEffect(() => {
    if (step === 'sound') player.sounds.look();
  }, [step, player]);

  const caption = captions.list.find((c) => c.id === captions.on);
  const onTv = movie.on === 'tv';
  const sound = onTv ? undefined : sounds.list.find((s) => s.id === sounds.on);
  const { qualities } = movie;
  const quality = qualities.list[qualities.now];
  const link = (to: SettingsStep, icon: Option<string>['icon'], value: string) => (
    <LinkRow icon={icon} label={t(TITLES[to])} value={value} onClick={() => show(to)} />
  );
  const steps: Record<SettingsStep, () => ReactNode> = {
    all: () => (
      <Rows>
        {link('speed', Gauge, view && view.rate !== 1 ? `${view.rate}×` : t('Normal'))}
        {link('captions', Captions, captions.loading ? t('Loading…') : (caption?.label ?? t('Off')))}
        {link('size', TypeOutline, t(SIZE_WORDS[captionSize]))}
        {link(
          'sound',
          AudioLines,
          sound?.label ?? (movie.mute ? t('Can’t play here') : (sounds.usual ?? t('The film’s own'))),
        )}
        {qualities.list.length > 1 && link('quality', SignalHigh, quality ? `${quality.height}p` : t('Automatic'))}
        {movie.on !== 'youtube' && (
          <LinkRow
            icon={Ratio}
            label={t('Picture')}
            value={
              zoom.scale > 1
                ? t('Zoomed {n}×', { n: zoom.scale.toFixed(1) })
                : fill
                  ? t('Fills the screen')
                  : t('Whole')
            }
            onClick={() => look.set(zoom.scale > 1 ? { zoom: FIT } : { fill: !fill })}
          />
        )}
        {player.tv && movie.on !== 'youtube' && (
          <LinkRow
            icon={Cast}
            label={t('Play on a TV')}
            value={player.tv.state.get().name ?? undefined}
            onClick={() => {
              onClose();
              void pickTv(player);
            }}
          />
        )}
        {link('sleep', Moon, sleepWords(sleep.choice, player.sleep.left()))}
        {link(
          'late',
          Bluetooth,
          player.ahead.get() ? t('{n} ms', { n: Math.round(player.ahead.get() * 1000) }) : t('Off'),
        )}
        {!finger && (
          <LinkRow
            icon={Keyboard}
            label={t('Keys')}
            value="?"
            onClick={() => look.set({ settings: null, keys: true })}
          />
        )}
        <LinkRow
          icon={Settings}
          label={t('More settings')}
          note={t('Chat pop-ups, effects, the sound of calls')}
          onClick={onMore}
        />
      </Rows>
    ),
    speed: () => <Speed player={player} rate={view?.rate ?? 1} alone={playback.alone} />,
    captions: () => (
      <>
        <ChoiceList
          label={t('Captions')}
          value={captions.on ?? ''}
          onChange={(id) => player.captions.pick(id || null)}
          options={[
            { value: '', label: t('Off') },
            ...captions.list.map((c) => ({
              value: c.id,
              label: c.label,
              ...(c.own ? { note: t('From this device') } : {}),
            })),
          ]}
        />
        {movie.on !== 'youtube' && (
          <OwnFile
            label={t('Use a file from this device')}
            accept=".srt,.vtt,text/vtt"
            onFile={(file) =>
              void file
                .arrayBuffer()
                .then((bytes) => player.captions.addOwn(file.name, new Uint8Array(bytes)))
                .then((read) => read || say(t('There are no captions in “{name}”', { name: file.name })))
            }
          />
        )}
        {captions.on !== null && movie.on !== 'youtube' && (
          <Delay value={captions.delay} onChange={player.captions.setDelay} />
        )}
      </>
    ),
    size: () => (
      <ChoiceList
        label={t('Caption size')}
        value={captionSize}
        onChange={playback.setCaptionSize}
        options={(Object.keys(CAPTION_SIZES) as CaptionSize[]).map((value) => ({ value, label: t(SIZE_WORDS[value]) }))}
      />
    ),
    sound: () =>
      onTv ? (
        <p className="text-muted">
          {t('A TV plays the film’s own sound. Another track plays again once the film is back on this device.')}
        </p>
      ) : (
        <>
          <ChoiceList
            label={t('Sound track')}
            value={sounds.on ?? ''}
            onChange={(id) => void player.sounds.pick(id || null)}
            options={[
              { value: '', label: sounds.usual ?? t('The film’s own') },
              ...sounds.list.map((s) => ({
                value: s.id,
                label: s.label,
                ...(s.own ? { note: t('From this device') } : {}),
              })),
            ]}
          />
          {sounds.tracks === 'looking' && (
            <p role="status" className="mt-2 text-label text-muted">
              {t('Looking for more in the file…')}
            </p>
          )}
          <OwnFile
            label={t('Use a sound file from this device')}
            accept="audio/*,.mka,.m4a,.ac3,.dts"
            onFile={(file) => void player.sounds.addOwn(file.name, file)}
          />
          {sounds.on !== null && <Delay value={sounds.delay} onChange={player.sounds.setDelay} />}
        </>
      ),
    quality: () => (
      <ChoiceList
        label={t('Picture quality')}
        value={String(qualities.now)}
        onChange={(n) => player.setQuality(Number(n))}
        options={[
          { value: '-1', label: t('Automatic'), note: t('As good as your connection allows') },
          ...qualities.list.map((q, i) => ({ value: String(i), label: `${q.height}p` })),
        ]}
      />
    ),
    sleep: () => (
      <ChoiceList
        label={t('Sleep timer')}
        value={String(sleep.choice)}
        onChange={(to) => player.sleep.set(to === 'null' ? null : to === 'end' ? 'end' : Number(to))}
        options={[
          { value: 'null', label: t('Off') },
          ...SLEEP_MINUTES.map((min) => ({
            value: String(min),
            label: t('After {min} minutes', { min }),
            ...(sleep.choice === min ? { note: sleepWords(min, player.sleep.left()) } : {}),
          })),
          { value: 'end', label: t('At the end of the film') },
        ]}
      />
    ),
    late: () => <Late player={player} />,
  };
  const last = useRef<SettingsStep>('all');
  if (step) last.current = step; // it leaves as it was
  const at = step ?? last.current;
  const note = NOTES[at];
  return (
    <Sheet
      open={open}
      onClose={onClose}
      by={playback.corner}
      title={t(TITLES[at])}
      note={at === 'speed' && !playback.alone ? t('Changes for everyone.') : note && t(note)}
      {...(at === 'all' ? {} : { onBack: () => show('all') })}
    >
      {steps[at]()}
    </Sheet>
  );
}
