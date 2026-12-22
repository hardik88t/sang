import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { EMOJI_CHOICES, oneEmoji } from '@sang/core';
import { Button } from '@/components/ui/button';
import { Card, Input, SegmentedControl, Switch } from '@/components/ui/primitives';
import {
  DATA_MODE_OPTIONS,
  EMOJI_SLOT_COUNT,
  allEmojiSlots,
  deviceSaveData,
  myEmojis,
  saveEmojiSlot,
  usePrefs,
  type EmojiBarOpacity,
  type EmojiBarSize,
  type ThemeChoice,
} from '@/lib/prefs';
import { toast } from 'sonner';

export function SettingsPage() {
  const [prefs, setPref] = usePrefs();
  const [slot, setSlot] = useState(0);
  const [customEmoji, setCustomEmoji] = useState('');
  const slots = allEmojiSlots(prefs);
  const rowLength = myEmojis(prefs).length;

  // Any slot can be set: the reaction row and the rest of the on-screen bar.
  const pickEmoji = (emoji: string) => {
    saveEmojiSlot(slot, emoji);
    setSlot((slot + 1) % EMOJI_SLOT_COUNT);
  };

  const slotButton = (e: string, i: number) => (
    <button
      key={i}
      type="button"
      onClick={() => setSlot(i)}
      aria-label={`Slot ${i + 1}: ${e}`}
      aria-pressed={slot === i}
      className={`h-10 rounded-xl border text-xl flex items-center justify-center cursor-pointer ${
        slot === i ? 'border-foreground bg-[var(--chip)] ring-2 ring-foreground/25' : 'border-border bg-transparent hover:bg-[var(--hover)]'
      }`}
    >
      {e}
    </button>
  );

  return (
    <div className="px-4 md:px-6 py-5 space-y-5 max-w-2xl">
      <div>
        <h1 className="text-lg font-bold tracking-tight">Settings</h1>
        <p className="text-xs text-muted-foreground">Saved on this device only.</p>
      </div>

      {/* Appearance */}
      <Card className="p-4 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Appearance</h2>
        <SegmentedControl<ThemeChoice>
          value={prefs.theme}
          onChange={(v) => setPref('theme', v)}
          options={[
            { value: 'system', label: 'System' },
            { value: 'dark', label: 'Dark' },
            { value: 'light', label: 'Light' },
          ]}
        />
      </Card>

      {/* While watching */}
      <Card className="p-4 space-y-3.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">While watching</h2>
        {([
          ['toasts', 'Chat pop-ups', 'Show subtle chat toasts over video while chat is closed'],
          ['reactions', 'Floating reactions', 'Show animated emoji reactions over the video'],
          ['emojiEffects', 'Reaction edge effects', 'Subtle edge glow & sparkles for ❤️, 😘, 🔥, 😂, 🎉'],
          ['cinema', 'Cinema mode', 'Full-width video with dimmed surroundings on desktop'],
          ['duck', 'Lower film volume while people talk', 'Gently dips film audio during active call speech'],
          ['headphones', 'Wired headphones mode', 'Disables browser echo-cancellation so wired stereo film audio stays crisp (Bluetooth buds still switch to mono if using the buds’ mic)'],
          ['avoidBluetoothMic', 'Keep Bluetooth stereo (use device mic)', 'Uses your phone or laptop mic instead of Bluetooth headset mic so film audio stays stereo'],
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
        <p className="text-xs text-muted-foreground">
          How much of a film this device saves while you watch. <Link to="/saved" className="font-medium text-[var(--link)] hover:underline">See your downloads</Link>
        </p>
        <div className="space-y-2">
          {DATA_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setPref('dataMode', opt.value)}
              className={`w-full rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                prefs.dataMode === opt.value ? 'border-foreground bg-[var(--chip)]' : 'border-border hover:bg-[var(--hover)]'
              }`}
            >
              <div className="text-sm font-semibold">{opt.label}</div>
              <div className="text-xs text-muted-foreground">{opt.desc(deviceSaveData())}</div>
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <div>
            <div className="text-sm font-semibold">Auto-clean 7+ day old downloads</div>
            <div className="text-xs text-muted-foreground">Off by default — past downloads are kept until you delete them</div>
          </div>
          <Switch
            aria-label="Auto-clean 7+ day old downloads"
            checked={prefs.autoCleanDownloads}
            onCheckedChange={(on) => setPref('autoCleanDownloads', on)}
          />
        </div>
      </Card>

      {/* Custom Emoji Reactions & On-Screen Bar */}
      <Card className="p-4 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Reaction row &amp; on-screen bar</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Select any slot in the reaction row or the rest of the on-screen bar, then tap an emoji. Hold the bar’s handle and drag it near an edge to attach it, or slide across to see more emojis.
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            className="shrink-0"
            onClick={() => {
              setPref('emojis', null);
              setPref('extraEmojis', null);
              setSlot(0);
            }}
          >
            Reset
          </Button>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">Bar size</div>
              <SegmentedControl<EmojiBarSize>
                value={prefs.emojiBarSize}
                onChange={(v) => setPref('emojiBarSize', v)}
                options={[
                  { value: 'sm', label: 'Compact' },
                  { value: 'md', label: 'Normal' },
                  { value: 'lg', label: 'Large' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">Opacity</div>
              <SegmentedControl<EmojiBarOpacity>
                value={prefs.emojiBarOpacity}
                onChange={(v) => setPref('emojiBarOpacity', v)}
                options={[
                  { value: 'subtle', label: 'Subtle' },
                  { value: 'medium', label: 'Medium' },
                  { value: 'solid', label: 'Solid' },
                ]}
              />
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-muted-foreground">Reaction row</div>
          <div className="grid grid-cols-8 gap-1.5">
            {slots.slice(0, rowLength).map((e, i) => slotButton(e, i))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-muted-foreground">More on the on-screen bar</div>
          <div className="grid grid-cols-8 gap-1.5">
            {slots.slice(rowLength).map((e, i) => slotButton(e, rowLength + i))}
          </div>
        </div>

        <div className="grid grid-cols-8 sm:grid-cols-10 gap-1 max-h-44 overflow-y-auto p-1">
          {EMOJI_CHOICES.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => pickEmoji(e)}
              className="h-9 rounded-lg text-lg hover:bg-accent flex items-center justify-center cursor-pointer"
            >
              {e}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = oneEmoji(customEmoji);
            if (!parsed) {
              toast.error('Please enter a single emoji');
              return;
            }
            pickEmoji(parsed);
            setCustomEmoji('');
            toast.success(`Added ${parsed} to slot ${slot + 1}`);
          }}
          className="flex gap-2"
        >
          <Input
            placeholder="Type or paste any custom emoji…"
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
          <Button type="submit" variant="secondary" className="h-10 shrink-0">
            Set
          </Button>
        </form>
      </Card>
    </div>
  );
}
