import { chooseLanguage } from '@/app/language.ts';
import { prefs, setPref } from '@/app/prefs.ts';
import { useStore } from '@/app/useStore.ts';
import { ReactionsSetup } from '@/features/reactions/ReactionsSetup.tsx';
import { resetReactions } from '@/features/reactions/settings.ts';
import { Settings } from './Settings.tsx';

export const SettingsPage = () => (
  <Settings
    prefs={useStore(prefs)}
    set={setPref}
    onLanguage={chooseLanguage}
    reactions={<ReactionsSetup />}
    onResetReactions={resetReactions}
  />
);
