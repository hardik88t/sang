import { t } from '@sang/words';
import { chooseLanguage } from '@/app/language.ts';
import { prefs, setPref } from '@/app/prefs.ts';
import { useStore } from '@/app/useStore.ts';
import { Sheet } from '@/ui';
import { LanguageChoice, Look, Watching } from './Settings.tsx';

/** The settings without leaving the film: from the menu of a room, or of a film alone. The reactions have a sheet of their own. */
export function SettingsHere({ open, onClose }: { open: boolean; onClose: () => void }) {
  const own = { prefs: useStore(prefs), set: setPref };
  return (
    <Sheet open={open} onClose={onClose} title={t('Settings')} note={t('Only for you, on this device.')}>
      <Watching {...own} />
      <Look {...own} />
      <LanguageChoice language={own.prefs.language} onLanguage={chooseLanguage} />
    </Sheet>
  );
}
