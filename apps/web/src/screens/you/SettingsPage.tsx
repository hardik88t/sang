import { prefs, setPref } from '@/app/prefs.ts';
import { useStore } from '@/app/useStore.ts';
import { Settings } from './Settings.tsx';

export const SettingsPage = () => <Settings prefs={useStore(prefs)} set={setPref} />;
