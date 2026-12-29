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

const TITLES: Record<SettingsStep, string> = {
  all: 'Film settings',
  speed: 'Playback speed',
  captions: 'Captions',
  size: 'Caption size',
  sound: 'Sound track',
  quality: 'Picture quality',
  sleep: 'Sleep timer',
  late: 'Bluetooth delay',
};
const NOTES: Partial<Record<SettingsStep, string>> = {
  sound: 'Only you hear it. The others keep theirs.',
  size: 'Only on this device.',
  sleep: 'Pauses the film for everyone.',
  late: 'Bluetooth headphones sound a moment late. If you hear things after the others do, this device starts that much earlier.',
};
const SIZE_WORDS: Record<CaptionSize, string> = {
  small: 'Small',
  normal: 'Normal',
  large: 'Large',
  huge: 'Extra large',
};
const seconds = (s: number) => `${s > 0 ? '+' : '−'}${Math.abs(s).toFixed(1)} s`;
const sleepWords = (choice: SleepChoice, left: number | null) =>
  choice === null ? 'Off' : choice === 'end' ? 'At the end of the film' : `${left} min left`;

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
      <p className="mb-2 text-label text-muted">{value ? `${seconds(value)} from its own time` : 'Out of step?'}</p>
      <div className="flex flex-wrap gap-2">
        {by(-0.5)}
        {by(-0.1)}
        {by(0.1)}
        {by(0.5)}
        {value !== 0 && (
          <Button small look="quiet" onClick={() => onChange(0)}>
            Reset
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
    <LinkRow icon={icon} label={TITLES[to]} value={value} onClick={() => show(to)} />
  );
  const steps: Record<SettingsStep, () => ReactNode> = {
    all: () => (
      <Rows>
        {link('speed', Gauge, view && view.rate !== 1 ? `${view.rate}×` : 'Normal')}
        {link('captions', Captions, captions.loading ? 'Loading…' : (caption?.label ?? 'Off'))}
        {link('size', TypeOutline, SIZE_WORDS[captionSize])}
        {link(
          'sound',
          AudioLines,
          sound?.label ?? (movie.mute ? 'Can’t play here' : (sounds.usual ?? 'The film’s own')),
        )}
        {qualities.list.length > 1 && link('quality', SignalHigh, quality ? `${quality.height}p` : 'Automatic')}
        {movie.on !== 'youtube' && (
          <LinkRow
            icon={Ratio}
            label="Picture"
            value={zoom.scale > 1 ? `Zoomed ${zoom.scale.toFixed(1)}×` : fill ? 'Fills the screen' : 'Whole'}
            onClick={() => look.set(zoom.scale > 1 ? { zoom: FIT } : { fill: !fill })}
          />
        )}
        {player.tv && movie.on !== 'youtube' && (
          <LinkRow
            icon={Cast}
            label="Play on a TV"
            value={player.tv.state.get().name ?? undefined}
            onClick={() => {
              onClose();
              void pickTv(player);
            }}
          />
        )}
        {link('sleep', Moon, sleepWords(sleep.choice, player.sleep.left()))}
        {link('late', Bluetooth, player.ahead.get() ? `${Math.round(player.ahead.get() * 1000)} ms` : 'Off')}
        {!finger && (
          <LinkRow icon={Keyboard} label="Keys" value="?" onClick={() => look.set({ settings: null, keys: true })} />
        )}
        <LinkRow
          icon={Settings}
          label="More settings"
          note="Chat pop-ups, effects, the sound of calls"
          onClick={onMore}
        />
      </Rows>
    ),
    speed: () => <Speed player={player} rate={view?.rate ?? 1} alone={playback.alone} />,
    captions: () => (
      <>
        <ChoiceList
          label="Captions"
          value={captions.on ?? ''}
          onChange={(id) => player.captions.pick(id || null)}
          options={[
            { value: '', label: 'Off' },
            ...captions.list.map((c) => ({
              value: c.id,
              label: c.label,
              ...(c.own ? { note: 'From this device' } : {}),
            })),
          ]}
        />
        {movie.on !== 'youtube' && (
          <OwnFile
            label="Use a file from this device"
            accept=".srt,.vtt,text/vtt"
            onFile={(file) =>
              void file
                .arrayBuffer()
                .then((bytes) => player.captions.addOwn(file.name, new Uint8Array(bytes)))
                .then((read) => read || say(`There are no captions in “${file.name}”`))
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
        label="Caption size"
        value={captionSize}
        onChange={playback.setCaptionSize}
        options={(Object.keys(CAPTION_SIZES) as CaptionSize[]).map((value) => ({ value, label: SIZE_WORDS[value] }))}
      />
    ),
    sound: () =>
      onTv ? (
        <p className="text-muted">
          A TV plays the film’s own sound. Another track plays again once the film is back on this device.
        </p>
      ) : (
        <>
          <ChoiceList
            label="Sound track"
            value={sounds.on ?? ''}
            onChange={(id) => void player.sounds.pick(id || null)}
            options={[
              { value: '', label: sounds.usual ?? 'The film’s own' },
              ...sounds.list.map((s) => ({
                value: s.id,
                label: s.label,
                ...(s.own ? { note: 'From this device' } : {}),
              })),
            ]}
          />
          {sounds.tracks === 'looking' && (
            <p role="status" className="mt-2 text-label text-muted">
              Looking for more in the file…
            </p>
          )}
          <OwnFile
            label="Use a sound file from this device"
            accept="audio/*,.mka,.m4a,.ac3,.dts"
            onFile={(file) => void player.sounds.addOwn(file.name, file)}
          />
          {sounds.on !== null && <Delay value={sounds.delay} onChange={player.sounds.setDelay} />}
        </>
      ),
    quality: () => (
      <ChoiceList
        label="Picture quality"
        value={String(qualities.now)}
        onChange={(n) => player.setQuality(Number(n))}
        options={[
          { value: '-1', label: 'Automatic', note: 'As good as your connection allows' },
          ...qualities.list.map((q, i) => ({ value: String(i), label: `${q.height}p` })),
        ]}
      />
    ),
    sleep: () => (
      <ChoiceList
        label="Sleep timer"
        value={String(sleep.choice)}
        onChange={(to) => player.sleep.set(to === 'null' ? null : to === 'end' ? 'end' : Number(to))}
        options={[
          { value: 'null', label: 'Off' },
          ...SLEEP_MINUTES.map((min) => ({
            value: String(min),
            label: `After ${min} minutes`,
            ...(sleep.choice === min ? { note: sleepWords(min, player.sleep.left()) } : {}),
          })),
          { value: 'end', label: 'At the end of the film' },
        ]}
      />
    ),
    late: () => <Late player={player} />,
  };
  const last = useRef<SettingsStep>('all');
  if (step) last.current = step; // it leaves as it was
  const at = step ?? last.current;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      by={playback.corner}
      title={TITLES[at]}
      note={at === 'speed' && !playback.alone ? 'Changes for everyone.' : NOTES[at]}
      {...(at === 'all' ? {} : { onBack: () => show('all') })}
    >
      {steps[at]()}
    </Sheet>
  );
}
