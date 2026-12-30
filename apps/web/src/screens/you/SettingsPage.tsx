import { type ComponentType, useEffect, useState } from 'react';
import { chooseLanguage } from '@/app/language.ts';
import { native } from '@/app/native.ts';
import { prefs, setPref } from '@/app/prefs.ts';
import { useStore } from '@/app/useStore.ts';
import { ReactionsSetup } from '@/features/reactions/ReactionsSetup.tsx';
import { resetReactions } from '@/features/reactions/settings.ts';
import { whenQuiet } from '@/ui';
import { Settings } from './Settings.tsx';

/** Fetched after the page itself, which is whole without it. */
function AboutTheApp() {
  const [Part, setPart] = useState<ComponentType>();
  useEffect(
    () =>
      whenQuiet(() =>
        import('@/features/phone/AppRows.tsx').then(
          (it) => setPart(() => it.AppRows),
          () => {},
        ),
      ),
    [],
  );
  return Part && <Part />;
}

export const SettingsPage = () => (
  <Settings
    prefs={useStore(prefs)}
    set={setPref}
    onLanguage={chooseLanguage}
    app={native().app && <AboutTheApp />}
    reactions={<ReactionsSetup />}
    onResetReactions={resetReactions}
  />
);
