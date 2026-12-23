import { CalendarClock } from 'lucide-react';
import { SettingsRow } from '@/components/SettingRows';
import { Switch } from '@/components/ui/primitives';
import { usePrefs } from '@/lib/prefs';

export const SAVING_NOTE = 'Films save whole while you watch, so they play offline. With Data Saver on, a slow connection or too little free space, only a few minutes are kept ahead.';

/** The 7-day cleanup's switch (lib/tidy.ts), on the Downloads and Settings pages. */
export function TidyRow() {
  const [prefs, setPref] = usePrefs();
  const name = 'Delete films not watched in 7 days';
  return (
    <SettingsRow icon={CalendarClock} name={name} sub="Only what Sang saved while you watched. Films you downloaded yourself stay">
      <Switch aria-label={name} checked={prefs.tidyDownloads} onCheckedChange={(on) => setPref('tidyDownloads', on)} />
    </SettingsRow>
  );
}
