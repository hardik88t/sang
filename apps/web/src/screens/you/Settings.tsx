import { LANGUAGES, type Language, type Phrase, t } from '@sang/words';
import { Bluetooth, Headphones, MessageSquare, Smile, Sparkles, Volume1 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Prefs, SetPref } from '@/app/prefs.ts';
import {
  Button,
  ChoiceList,
  cx,
  type Icon,
  LinkRow,
  Page,
  ROW,
  Rows,
  Segments,
  type SegmentsProps,
  SwitchRow,
} from '@/ui';

type OnOff = { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs];
interface Line {
  key: OnOff;
  icon: Icon;
  label: Phrase;
  note: Phrase;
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
    note: 'A glow at the edges, and more when people tap fast or together: try ❤️ 😂 🔥 👏 😭 🍿 🎉 😘 👻 ❄️ 🌧️ ⭐ 💔 🏏, or hold one down',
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

const Switches = ({ lines, prefs, set }: Own & { lines: readonly Line[] }) =>
  lines.map((l) => (
    <SwitchRow
      key={l.key}
      icon={l.icon}
      label={t(l.label)}
      note={t(l.note)}
      checked={prefs[l.key]}
      onChange={(on) => set(l.key, on)}
    />
  ));

// These are on the page, and in a sheet over the film: SettingsHere.tsx.
interface Own {
  prefs: Prefs;
  set: SetPref;
}
/** Each is called as its own readers call it, so whoever landed in the wrong one finds the way out. */
const NAMES: Record<Language, string> = { en: 'English', gu: 'ગુજરાતી' };
export interface Speaks {
  onLanguage: (language: Prefs['language']) => void;
}
/** A name, and its few choices in a pill beside it: under it only where big letters leave no room. */
const PillRow = <T extends string>(pill: SegmentsProps<T>) => (
  <div className={cx(ROW, 'flex-wrap gap-y-1')}>
    <span className="grow whitespace-nowrap text-body">{pill.label}</span>
    <Segments {...pill} snug />
  </div>
);
export const Look = ({ prefs, set, onLanguage }: Own & Speaks) => (
  <Rows title={t('Look')}>
    <PillRow
      label={t('Theme')}
      value={prefs.theme}
      onChange={(v) => set('theme', v)}
      options={[
        { value: 'system', label: t('Auto') },
        { value: 'dark', label: t('Dark') },
        { value: 'light', label: t('Light') },
      ]}
    />
    <PillRow
      label={t('Language')}
      value={prefs.language}
      onChange={onLanguage}
      options={[{ value: 'system', label: t('Auto') }, ...LANGUAGES.map((value) => ({ value, label: NAMES[value] }))]}
    />
  </Rows>
);

export const Watching = (p: Own) => (
  <>
    <Rows title={t('While watching')}>
      <Switches lines={WATCHING} {...p} />
    </Rows>
    <Rows title={t('Sound in calls')}>
      <Switches lines={SOUND} {...p} />
    </Rows>
    <Rows title={t('Your microphone')}>
      <ChoiceList
        label={t('Your microphone')}
        value={p.prefs.noise}
        onChange={(v) => p.set('noise', v)}
        options={[
          {
            value: 'clear',
            label: t('Clear voice'),
            note: t('Only your voice: the film, fans and typing are taken out'),
          },
          { value: 'standard', label: t('Standard'), note: t('The browser’s own noise cancelling') },
          { value: 'original', label: t('Original sound'), note: t('As your mic hears it. Best with headphones') },
        ]}
      />
    </Rows>
  </>
);

export interface SettingsProps extends Own, Speaks {
  /** The bar's editor, from features/reactions. */
  reactions?: ReactNode;
  onResetReactions?: () => void;
}
export function Settings({ prefs, set, onLanguage, reactions, onResetReactions }: SettingsProps) {
  return (
    <Page
      title={t('Settings')}
      back={{ href: '/you', label: t('You') }}
      note={t('Only for you, on this device.')}
      width="list"
    >
      <Look prefs={prefs} set={set} onLanguage={onLanguage} />
      <Watching prefs={prefs} set={set} />
      {reactions && (
        <section className="mb-8">
          <div className="mb-1 flex items-center">
            <h2 className="flex-1 font-voice text-heading">{t('Reactions')}</h2>
            <Button small look="quiet" onClick={onResetReactions}>
              {t('Reset')}
            </Button>
          </div>
          <p className="mb-3 text-label text-muted">
            {t('The bar over the film and the row in the chat.')}{' '}
            <span className="hidden mouse:inline">{t('Shift and 1 to 8 send the first eight.')}</span>
          </p>
          {reactions}
        </section>
      )}
      <Rows>
        <LinkRow label={t('Downloads and space')} href="/you/downloads" />
      </Rows>
    </Page>
  );
}
