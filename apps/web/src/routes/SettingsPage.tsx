import { useState } from 'react';
import { EMOJI_CHOICES, oneEmoji } from '@sang/core';
import { Button } from '@/components/ui/button';
import { Card, Input, SegmentedControl, Switch } from '@/components/ui/primitives';
import {
  DATA_MODE_OPTIONS,
  deviceSaveData,
  myEmojis,
  usePrefs,
  type EmojiBarOpacity,
  type EmojiBarSize,
  type EmojiBarStyle,
  type ThemeChoice,
} from '@/lib/prefs';
import { toast } from 'sonner';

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
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Reaction row &amp; on-screen bar</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Select a slot, then tap any emoji. Drag the on-screen bar near any edge to attach it, or slide across to see more emojis.
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => { setPref('emojis', null); setSlot(0); }}>Reset</Button>
        </div>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-muted-foreground">On-screen style (when chat is closed)</div>
            <SegmentedControl<EmojiBarStyle>
              value={prefs.emojiBarStyle}
              onChange={(v) => setPref('emojiBarStyle', v)}
              options={[
                { value: 'compact', label: 'Compact button' },
                { value: 'expanded', label: 'Always expanded' },
              ]}
            />
          </div>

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
              <div className="text-xs font-medium text-muted-foreground">Docked opacity</div>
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

        <div className="grid grid-cols-8 gap-1.5">
          {row.map((e, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setSlot(i)}
              className={`h-10 rounded-xl border text-xl flex items-center justify-center cursor-pointer ${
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
          <Button type="submit" variant="secondary" size="sm" className="shrink-0">
            Set
          </Button>
        </form>
      </Card>
    </div>
  );
}
