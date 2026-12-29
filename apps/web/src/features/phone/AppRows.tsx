import type { Native, NativeApp, NativeUpdate } from '@sang/bridge/web';
import { useQuery } from '@tanstack/react-query';
import { BatteryCharging, Smartphone } from 'lucide-react';
import { native } from '@/app/native.ts';
import { useStore } from '@/app/useStore.ts';
import { LinkRow, Rows } from '@/ui';
import { pressUpdate } from './update.ts';
import { updateWords } from './words.ts';

/** About the Android app: its version and updates inside it, where to get it in the browser of an Android phone. */
export function AppRows() {
  const phone = native();
  return phone.app ? <InTheApp phone={phone} app={phone.app} /> : <GetTheApp />;
}

const InTheApp = ({ phone, app }: { phone: Native; app: NativeApp }) => (
  <Rows title="The app">
    {phone.update ? (
      <Update phone={phone} update={phone.update} version={app.version} />
    ) : (
      <LinkRow
        icon={Smartphone}
        label="Sang for Android"
        note="A version for trying out"
        value={app.version}
        onClick={() => app.openSettings('app')}
      />
    )}
    <LinkRow
      icon={BatteryCharging}
      label="Stops with the screen off?"
      note="Some phones close apps to save battery. Let Sang run without limits here"
      onClick={() => app.openSettings('battery')}
    />
  </Rows>
);

function Update({ phone, update, version }: { phone: Native; update: NativeUpdate; version: string }) {
  const { note, press } = updateWords(useStore(update.state));
  return (
    <LinkRow
      icon={Smartphone}
      label="Sang for Android"
      note={note}
      value={press ?? version}
      onClick={() => (press ? pressUpdate(phone) : void update.check())}
    />
  );
}

function GetTheApp() {
  const newest = useQuery({
    queryKey: ['android-app'],
    queryFn: async () => {
      const answer = await fetch('/app/latest.json');
      // Read in every case: an answer nobody reads keeps its connection busy.
      const app = (await answer.json()) as { version: string; bytes: number };
      return answer.ok ? app : null;
    },
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  if (!newest.data) return null;
  return (
    <Rows title="The app">
      <LinkRow
        icon={Smartphone}
        label="Get Sang for Android"
        note="Calls and films go on with the screen off, and saved films play without internet"
        value={`${(newest.data.bytes / 1e6).toFixed(1)} MB`}
        onClick={() => window.location.assign('/app/sang.apk')}
      />
    </Rows>
  );
}
