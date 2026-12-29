import { SPEEDS } from '@sang/protocol';
import { useState } from 'react';
import { Button, ChoiceList } from '@/ui';
import type { Player } from '../player/player.ts';

export function Speed({ player, rate, alone }: { player: Player; rate: number; alone: boolean }) {
  return (
    <ChoiceList
      label="Playback speed"
      value={String(rate)}
      onChange={(to) => {
        const next = SPEEDS.find((s) => String(s) === to);
        if (next) player.do({ do: 'rate', rate: next });
      }}
      options={SPEEDS.map((s) => ({
        value: String(s),
        label: s === 1 ? 'Normal' : `${s}×`,
        ...(s === 2 && !alone ? { note: 'Or hold a finger on the film' } : {}),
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
      <output className="numbers block text-center font-voice text-display">{ms} ms</output>
      <input
        type="range"
        aria-label="How late the sound comes"
        aria-valuetext={`${ms} milliseconds`}
        min={-MOST_MS}
        max={MOST_MS}
        step={STEP_MS}
        value={ms}
        onChange={(e) => set(Number(e.target.value))}
        className="my-3 h-11 w-full cursor-pointer accent-(--accent)"
      />
      <div className="flex justify-center gap-2">
        <Button small onClick={() => set(ms - STEP_MS)}>
          −{STEP_MS} ms
        </Button>
        <Button small onClick={() => set(ms + STEP_MS)}>
          +{STEP_MS} ms
        </Button>
        <Button small look="quiet" disabled={!ms} onClick={() => set(0)}>
          Reset
        </Button>
      </div>
    </div>
  );
}
