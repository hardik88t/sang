import { Link } from '@tanstack/react-router';
import { Bluetooth, Check, CloudDownload, Eraser, FastForward, Headphones, MessageSquare, MonitorSmartphone, Moon, Radio, RectangleHorizontal, Smile, Sparkles, Sun, Volume1, Wand2, type LucideIcon } from 'lucide-react';
import { ReactionsSetup } from '@/components/ReactionsSetup';
import { SettingsPageFrame, SettingsRow, SettingsSection } from '@/components/SettingRows';
import { Switch } from '@/components/ui/primitives';
import {
  DATA_MODE_OPTIONS,
  deviceSaveData,
  resetBar,
  usePrefs,
  type ThemeChoice,
} from '@/lib/prefs';

const MODE_ICON: Record<(typeof DATA_MODE_OPTIONS)[number]['value'], LucideIcon> = { auto: Wand2, full: CloudDownload, buffer: FastForward, stream: Radio };

export function SettingsPage() {
  const [prefs, setPref] = usePrefs();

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
          ['duck', 'Lower the film while people talk', 'The film drops to half its volume while someone in the call speaks', Volume1],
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
        note="The bar over the video and the row in the chat. Shift and 1 to 8 send the first eight."
        action={<button type="button" className="sang-chip-btn" onClick={resetBar}>Reset</button>}
      >
        <div className="mx-5 pt-2 sm:mx-0"><ReactionsSetup /></div>
      </SettingsSection>
    </SettingsPageFrame>
  );
}
