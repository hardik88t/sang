import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Bluetooth, Check, CloudDownload, Eraser, FastForward, Headphones, MessageSquare, MonitorSmartphone, Moon, Radio, RectangleHorizontal, Smile, Sparkles, Sun, Volume1, Wand2, type LucideIcon } from 'lucide-react';
import { EMOJI_CHOICES, oneEmoji } from '@sang/core';
import { Button } from '@/components/ui/button';
import { SettingsPageFrame, SettingsRow, SettingsSection } from '@/components/SettingRows';
import { Input, SegmentedControl, Switch } from '@/components/ui/primitives';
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

const MODE_ICON: Record<(typeof DATA_MODE_OPTIONS)[number]['value'], LucideIcon> = { auto: Wand2, full: CloudDownload, buffer: FastForward, stream: Radio };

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
      className={`grid h-10 cursor-pointer place-items-center rounded-lg bg-[var(--chip)] text-xl hover:bg-[var(--chip-hover)] ${slot === i ? 'ring-2 ring-foreground' : ''}`}
    >
      {e}
    </button>
  );

  return (
    <SettingsPageFrame title="Settings" sub="Just for you, on this device.">
      <SettingsSection title="Appearance">
        {([['system', 'Use device theme', MonitorSmartphone], ['dark', 'Dark', Moon], ['light', 'Light', Sun]] as Array<[ThemeChoice, string, LucideIcon]>).map(([value, name, icon]) => (
          <SettingsRow key={value} icon={icon} name={name} pressed={prefs.theme === value} onClick={() => setPref('theme', value)}>
            <Check className={`h-5 w-5 shrink-0 text-[var(--coral)] ${prefs.theme === value ? '' : 'invisible'}`} />
          </SettingsRow>
        ))}
      </SettingsSection>

      <SettingsSection title="While watching">
        {([
          ['toasts', 'Chat pop-ups', 'New messages show over the video while the chat is closed', MessageSquare],
          ['reactions', 'Floating reactions', 'Emoji float over the video when someone reacts', Smile],
          ['emojiEffects', 'Reaction edge effects', 'A soft glow at the screen’s edges for ❤️ 😘 🔥 😂 🎉', Sparkles],
          ['cinema', 'Cinema mode', 'A full-width video with everything around it dimmed, on a computer', RectangleHorizontal],
        ] as const).map(([key, name, sub, icon]) => (
          <SettingsRow key={key} icon={icon} name={name} sub={sub}>
            <Switch aria-label={name} checked={Boolean(prefs[key])} onCheckedChange={(on) => setPref(key, on)} />
          </SettingsRow>
        ))}
      </SettingsSection>

      <SettingsSection title="Sound in calls">
        {([
          ['duck', 'Lower the film while people talk', 'The film gets quieter while someone in the call speaks', Volume1],
          ['headphones', 'Wired headphones mode', 'Turns off echo cancelling, so the film stays in clear stereo. Bluetooth buds still go to mono if you use their mic', Headphones],
          ['avoidBluetoothMic', 'Keep Bluetooth stereo', 'Uses this device’s own mic instead of the headset’s, so the film stays in stereo', Bluetooth],
        ] as const).map(([key, name, sub, icon]) => (
          <SettingsRow key={key} icon={icon} name={name} sub={sub}>
            <Switch aria-label={name} checked={Boolean(prefs[key])} onCheckedChange={(on) => setPref(key, on)} />
          </SettingsRow>
        ))}
      </SettingsSection>

      <SettingsSection
        title="Data and downloads"
        note="How much of a film this device keeps while you watch."
        action={<Link to="/saved" className="sang-chip-btn">See downloads</Link>}
      >
        {DATA_MODE_OPTIONS.map((opt) => (
          <SettingsRow key={opt.value} icon={MODE_ICON[opt.value]} name={opt.label} sub={opt.desc(deviceSaveData())} pressed={prefs.dataMode === opt.value} onClick={() => setPref('dataMode', opt.value)}>
            <Check className={`h-5 w-5 shrink-0 text-[var(--coral)] ${prefs.dataMode === opt.value ? '' : 'invisible'}`} />
          </SettingsRow>
        ))}
        <SettingsRow icon={Eraser} name="Delete downloads not watched in 7 days" sub="Off unless you turn it on">
          <Switch aria-label="Delete downloads not watched in 7 days" checked={prefs.autoCleanDownloads} onCheckedChange={(on) => setPref('autoCleanDownloads', on)} />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title="Reactions"
        note="Tap a place in the row or the bar, then the emoji to put there. Drag the bar over the video by its handle; near an edge it stays there."
        action={(
          <button
            type="button"
            className="sang-chip-btn"
            onClick={() => {
              setPref('emojis', null);
              setPref('extraEmojis', null);
              setSlot(0);
            }}
          >
            Reset
          </button>
        )}
      >
        <div className="mx-3 space-y-4 pt-2 sm:mx-0">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="text-[13px] font-medium">Bar size</div>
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
              <div className="text-[13px] font-medium">Bar opacity</div>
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
          <div className="space-y-1.5">
            <div className="text-[13px] font-medium">Your reactions row</div>
            <div className="grid grid-cols-8 gap-1.5">{slots.slice(0, rowLength).map((e, i) => slotButton(e, i))}</div>
          </div>
          <div className="space-y-1.5">
            <div className="text-[13px] font-medium">More on the bar over the video</div>
            <div className="grid grid-cols-8 gap-1.5">{slots.slice(rowLength).map((e, i) => slotButton(e, rowLength + i))}</div>
          </div>
          <div className="space-y-1.5">
            <div className="text-[13px] font-medium">Choose an emoji</div>
            <div className="grid max-h-[176px] grid-cols-8 gap-1 overflow-y-auto overscroll-contain rounded-xl bg-[var(--chip)] p-1.5 sm:grid-cols-12">
              {EMOJI_CHOICES.map((e) => (
                <button key={e} type="button" onClick={() => pickEmoji(e)} className="grid h-9 cursor-pointer place-items-center rounded-lg text-lg hover:bg-[var(--chip-hover)]">
                  {e}
                </button>
              ))}
            </div>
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
        </div>
      </SettingsSection>
    </SettingsPageFrame>
  );
}
