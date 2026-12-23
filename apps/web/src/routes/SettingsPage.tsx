import { Link } from '@tanstack/react-router';
import { Bluetooth, Check, Headphones, MessageSquare, MonitorSmartphone, Moon, RectangleHorizontal, Smile, Sparkles, Sun, Volume1, type LucideIcon } from 'lucide-react';
import { NoiseCancelSetting } from '@/components/NoiseCancelSetting';
import { ReactionsSetup } from '@/components/ReactionsSetup';
import { SettingsPageFrame, SettingsRow, SettingsSection } from '@/components/SettingRows';
import { SAVING_NOTE, TidyRow } from '@/components/TidyRow';
import { Switch } from '@/components/ui/primitives';
import {
  EFFECTS_NOTE,
  resetBar,
  usePrefs,
  type ThemeChoice,
} from '@/lib/prefs';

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
          ['emojiEffects', 'Special effects', EFFECTS_NOTE, Sparkles],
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
        <div className="px-3 py-2 sm:px-2"><NoiseCancelSetting /></div>
      </SettingsSection>

      <SettingsSection
        title="Data and downloads"
        note={SAVING_NOTE}
        action={<Link to="/saved" className="sang-chip-btn">See downloads</Link>}
      >
        <TidyRow />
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
