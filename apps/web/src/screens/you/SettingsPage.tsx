import { lazy, Suspense } from 'react';
import { prefs, setPref } from '@/app/prefs.ts';
import { useStore } from '@/app/useStore.ts';
import { ReactionsSetup } from '@/features/reactions/ReactionsSetup.tsx';
import { resetReactions } from '@/features/reactions/settings.ts';
import { whenQuiet } from '@/ui';
import { Settings } from './Settings.tsx';

/** Fetched after the page itself, and only where the app can be. */
const AppRows = lazy(async () => {
  await new Promise<void>((quiet) => whenQuiet(quiet));
  return { default: (await import('@/features/phone/AppRows.tsx')).AppRows };
});
const onAndroid = /Android/.test(navigator.userAgent);

export const SettingsPage = () => (
  <Settings
    prefs={useStore(prefs)}
    set={setPref}
    app={
      onAndroid && (
        <Suspense>
          <AppRows />
        </Suspense>
      )
    }
    reactions={<ReactionsSetup />}
    onResetReactions={resetReactions}
  />
);
