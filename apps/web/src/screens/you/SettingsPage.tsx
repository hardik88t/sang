import { type ComponentType, useEffect, useState } from 'react';
import { prefs, setPref } from '@/app/prefs.ts';
import { useStore } from '@/app/useStore.ts';
import { ReactionsSetup } from '@/features/reactions/ReactionsSetup.tsx';
import { resetReactions } from '@/features/reactions/settings.ts';
import { whenQuiet } from '@/ui';
import { Settings } from './Settings.tsx';

const appRows = () =>
  window.sangNative
    ? import('@/features/phone/AppRows.tsx').then((it) => it.AppRows)
    : import('@/features/phone/GetTheApp.tsx').then((it) => it.GetTheApp);

/** Fetched after the page itself, which is whole without it. */
function AboutTheApp() {
  const [Part, setPart] = useState<ComponentType>();
  useEffect(
    () =>
      whenQuiet(() =>
        appRows().then(
          (part) => setPart(() => part),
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
    app={/Android/.test(navigator.userAgent) && <AboutTheApp />}
    reactions={<ReactionsSetup />}
    onResetReactions={resetReactions}
  />
);
