import { prefs, setPref } from '@/app/prefs.ts';
import { useStore } from '@/app/useStore.ts';
import { AppRows } from '@/features/phone/AppRows.tsx';
import { Settings } from './Settings.tsx';

export const SettingsPage = () => <Settings prefs={useStore(prefs)} set={setPref} app={<AppRows />} />;
