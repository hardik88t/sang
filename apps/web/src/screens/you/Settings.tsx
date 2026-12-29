import {
  Bluetooth,
  Headphones,
  MessageSquare,
  MonitorSmartphone,
  Moon,
  RectangleHorizontal,
  Smile,
  Sparkles,
  Sun,
  Volume1,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, ChoiceList, type Icon, LinkRow, Page, Rows, SwitchRow } from '@/ui';

/** What is kept on the device. The player's own settings sheet draws the same list. */
export interface Prefs {
  theme: 'system' | 'dark' | 'light';
  toasts: boolean;
  reactions: boolean;
  effects: boolean;
  cinema: boolean;
  duck: boolean;
  wired: boolean;
  bluetooth: boolean;
  noise: 'clear' | 'standard' | 'original';
}
type OnOff = { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs];
type SetPref = <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;
interface Line {
  key: OnOff;
  icon: Icon;
  label: string;
  note: string;
}
const WATCHING: readonly Line[] = [
  {
    key: 'toasts',
    icon: MessageSquare,
    label: 'Chat pop-ups',
    note: 'New messages show over the film while the chat is closed',
  },
  { key: 'reactions', icon: Smile, label: 'Floating reactions', note: 'Emoji float over the film when someone reacts' },
  {
    key: 'effects',
    icon: Sparkles,
    label: 'Special effects',
    note: 'A glow at the edges, and more when people tap fast or together: try ❤️ 😂 🔥 👏 😭 🍿 🎉 😘 👻, or hold one down',
  },
  {
    key: 'cinema',
    icon: RectangleHorizontal,
    label: 'Cinema mode',
    note: 'A film as wide as the window with everything around it dimmed, on a computer',
  },
];
const SOUND: readonly Line[] = [
  {
    key: 'duck',
    icon: Volume1,
    label: 'Lower the film while people talk',
    note: 'It drops to half its volume while someone in the call speaks',
  },
  {
    key: 'wired',
    icon: Headphones,
    label: 'Wired headphones',
    note: 'Turns off echo cancelling, so the film stays in clear stereo. Bluetooth buds still go to mono if you use their mic',
  },
  {
    key: 'bluetooth',
    icon: Bluetooth,
    label: 'Keep Bluetooth stereo',
    note: 'Uses this device’s own mic instead of the headset’s, so the film stays in stereo',
  },
];

const Switches = ({ lines, prefs, set }: { lines: readonly Line[]; prefs: Prefs; set: SetPref }) =>
  lines.map((l) => (
    <SwitchRow
      key={l.key}
      icon={l.icon}
      label={l.label}
      note={l.note}
      checked={prefs[l.key]}
      onChange={(on) => set(l.key, on)}
    />
  ));

export const WatchingSettings = (p: { prefs: Prefs; set: SetPref }) => (
  <Rows title="While watching">
    <Switches lines={WATCHING} {...p} />
  </Rows>
);
export const CallSettings = (p: { prefs: Prefs; set: SetPref }) => (
  <>
    <Rows title="Sound in calls">
      <Switches lines={SOUND} {...p} />
    </Rows>
    <Rows title="Your microphone">
      <ChoiceList
        label="Your microphone"
        value={p.prefs.noise}
        onChange={(v) => p.set('noise', v)}
        options={[
          { value: 'clear', label: 'Clear voice', note: 'Only your voice: the film, fans and typing are taken out' },
          { value: 'standard', label: 'Standard', note: 'The browser’s own noise cancelling' },
          { value: 'original', label: 'Original sound', note: 'As your mic hears it. Best with headphones' },
        ]}
      />
    </Rows>
  </>
);

export interface SettingsProps {
  prefs: Prefs;
  set: SetPref;
  /** The bar's editor, from features/reactions. */
  reactions: ReactNode;
  onResetReactions: () => void;
}
export function Settings({ prefs, set, reactions, onResetReactions }: SettingsProps) {
  return (
    <Page title="Settings" back={{ href: '/you', label: 'You' }} note="Only for you, on this device." width="list">
      <Rows title="Look">
        <ChoiceList
          label="Look"
          value={prefs.theme}
          onChange={(v) => set('theme', v)}
          options={[
            { value: 'system', label: 'Like the device', icon: MonitorSmartphone },
            { value: 'dark', label: 'Dark', icon: Moon },
            { value: 'light', label: 'Light', icon: Sun, note: 'The film and its controls stay dark' },
          ]}
        />
      </Rows>
      <WatchingSettings prefs={prefs} set={set} />
      <CallSettings prefs={prefs} set={set} />
      <section className="mb-8">
        <div className="mb-1 flex items-center">
          <h2 className="flex-1 font-voice text-heading">Reactions</h2>
          <Button small look="quiet" onClick={onResetReactions}>
            Reset
          </Button>
        </div>
        <p className="mb-3 text-label text-muted">
          The bar over the film and the row in the chat. Shift and 1 to 8 send the first eight.
        </p>
        {reactions}
      </section>
      <Rows>
        <LinkRow label="Downloads and space" href="/you/downloads" />
      </Rows>
    </Page>
  );
}
