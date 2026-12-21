import { useState } from 'react';
import { EMOJI_CHOICES, oneEmoji } from '@sang/core';
import { Button } from '@/components/ui/button';
import { Card, Input, Switch } from '@/components/ui/primitives';
import { deviceSaveData, myEmojis, usePrefs, type DataMode, type ThemeChoice } from '@/lib/prefs';

export function SettingsPage() {
  const [prefs, setPref] = usePrefs();
  const [slot, setSlot] = useState(0);
  const [customEmoji, setCustomEmoji] = useState('');
  const row = myEmojis(prefs);

  const pickEmoji = (emoji: string) => {
    const next = [...row];
    const existing = next.indexOf(emoji);
    if (existing !== -1) next[existing] = next[slot]!;
    next[slot] = emoji;
    setPref('emojis', next);
    setSlot((slot + 1) % next.length);
  };

  return (
    <div className="px-4 md:px-6 py-5 space-y-5 max-w-2xl">
      <div>
        <h1 className="text-lg font-bold tracking-tight">Settings</h1>
        <p className="text-xs text-muted-foreground">Saved on this device only.</p>
      </div>

      {/* Appearance */}
      <Card className="p-4 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Appearance</h2>
        <div className="grid grid-cols-3 gap-2">
          {([
            ['system', 'System'],
            ['dark', 'Dark'],
            ['light', 'Light'],
          ] as Array<[ThemeChoice, string]>).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setPref('theme', val)}
              className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${
                prefs.theme === val
                  ? 'border-foreground bg-[var(--chip-on)] text-[var(--chip-on-text)]'
                  : 'border-border hover:bg-[var(--hover)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </Card>

      {/* While watching */}
      <Card className="p-4 space-y-3.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">While watching</h2>
        {([
          ['toasts', 'Chat pop-ups', 'Show subtle chat toasts over video while chat is closed'],
          ['reactions', 'Floating reactions & edge FX', 'Show animated reactions and subtle edge glow effects'],
          ['cinema', 'Cinema mode', 'Dim surrounding chrome during playback'],
          ['duck', 'Lower film volume while people talk', 'Gently dips film audio during active call speech'],
          ['headphones', 'Using headphones (cleaner call audio)', 'Disables browser echo-cancellation so film sound stays crisp'],
        ] as const).map(([key, title, sub]) => (
          <div key={key} className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold">{title}</div>
              <div className="text-xs text-muted-foreground">{sub}</div>
            </div>
            <Switch aria-label={title} checked={Boolean(prefs[key])} onCheckedChange={(on) => setPref(key, on)} />
          </div>
        ))}
      </Card>

      {/* Data Usage */}
      <Card className="p-4 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Data &amp; Offline Saving</h2>
        <div className="space-y-2">
          {([
            ['auto', 'Auto (follows device Data Saver)', deviceSaveData() ? 'Device Data Saver detected → 20 MiB buffer' : 'Normal network → full offline save'],
            ['full', 'Save full film', 'Download entire film in background for offline & instant seeks'],
            ['buffer', 'Buffer ahead only (20 MiB)', 'Lower mobile data usage while preventing stalls'],
            ['stream', 'Stream only', 'No background downloading'],
          ] as Array<[DataMode, string, string]>).map(([val, title, sub]) => (
            <button
              key={val}
              type="button"
              onClick={() => setPref('dataMode', val)}
              className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                prefs.dataMode === val ? 'border-foreground bg-[var(--chip)]' : 'border-border hover:bg-[var(--hover)]'
              }`}
            >
              <div className="text-sm font-semibold">{title}</div>
              <div className="text-xs text-muted-foreground">{sub}</div>
            </button>
          ))}
        </div>
      </Card>

      {/* Custom Emoji Reactions */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Your reaction row</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Select a slot, then tap any emoji below.</p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => { setPref('emojis', null); setSlot(0); }}>Reset</Button>
        </div>

        <div className="grid grid-cols-8 gap-1.5">
          {row.map((e, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setSlot(i)}
              className={`h-10 rounded-lg border text-xl flex items-center justify-center cursor-pointer ${
                slot === i ? 'border-foreground bg-[var(--chip)] ring-2 ring-foreground/25' : 'border-border bg-transparent hover:bg-[var(--hover)]'
              }`}
            >
              {e}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-8 sm:grid-cols-10 gap-1 max-h-44 overflow-y-auto p-1">
          {EMOJI_CHOICES.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => pickEmoji(e)}
              className="h-9 rounded-md text-lg hover:bg-accent flex items-center justify-center cursor-pointer"
            >
              {e}
            </button>
          ))}
        </div>

        <Input
          placeholder="Or type / paste any custom emoji…"
          value={customEmoji}
          onChange={(e) => {
            const parsed = oneEmoji(e.target.value);
            if (parsed) {
              pickEmoji(parsed);
              setCustomEmoji('');
            } else {
              setCustomEmoji(e.target.value);
            }
          }}
        />
      </Card>
    </div>
  );
}
