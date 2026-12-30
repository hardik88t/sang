import { SPEEDS } from '@sang/protocol';
import { t } from '@sang/words';
import { useState } from 'react';
import { Button, ChoiceList } from '@/ui';
import type { Player } from '../player/player.ts';

export function Speed({ player, rate, alone }: { player: Player; rate: number; alone: boolean }) {
  return (
    <ChoiceList
      label={t('Playback speed')}
      value={String(rate)}
      onChange={(to) => {
        const next = SPEEDS.find((s) => String(s) === to);
        if (next) player.do({ do: 'rate', rate: next });
      }}
      options={SPEEDS.map((s) => ({
        value: String(s),
        label: s === 1 ? t('Normal') : `${s}×`,
        ...(s === 2 && !alone ? { note: t('Or hold a finger on the film') } : {}),
      }))}
    />
  );
}

const STEP_MS = 25;
const MOST_MS = 300;

/** Sound that arrives late, over Bluetooth: this device plays that much ahead of the room, so it's heard on time. */
export function Late({ player }: { player: Player }) {
  const [ms, setMs] = useState(Math.round(player.ahead.get() * 1000));
  const set = (to: number) => {
    const next = Math.max(-MOST_MS, Math.min(MOST_MS, to));
    setMs(next);
    player.ahead.set(next / 1000);
  };
  return (
    <div>
      <output className="numbers block text-center font-voice text-display">{t('{n} ms', { n: ms })}</output>
      <input
        type="range"
        aria-label={t('How late the sound comes')}
        aria-valuetext={t('{n} milliseconds', { n: ms })}
        min={-MOST_MS}
        max={MOST_MS}
        step={STEP_MS}
        value={ms}
        onChange={(e) => set(Number(e.target.value))}
        className="my-3 h-11 w-full cursor-pointer accent-(--accent)"
      />
      <div className="flex justify-center gap-2">
        <Button small onClick={() => set(ms - STEP_MS)}>
          −{t('{n} ms', { n: STEP_MS })}
        </Button>
        <Button small onClick={() => set(ms + STEP_MS)}>
          +{t('{n} ms', { n: STEP_MS })}
        </Button>
        <Button small look="quiet" disabled={!ms} onClick={() => set(0)}>
          {t('Reset')}
        </Button>
      </div>
    </div>
  );
}
