import type { Native, NativeApp, NativeUpdate } from '@sang/bridge/web';
import { t } from '@sang/words';
import { BatteryCharging, Smartphone } from 'lucide-react';
import { native } from '@/app/native.ts';
import { useStore } from '@/app/useStore.ts';
import { LinkRow, Rows } from '@/ui';
import { pressUpdate } from './update.ts';
import { updateWords } from './words.ts';

/** In the Android app: its version, its updates, and what keeps it going with the screen off. */
export function AppRows() {
  const phone = native();
  return phone.app && <About phone={phone} app={phone.app} />;
}

const About = ({ phone, app }: { phone: Native; app: NativeApp }) => (
  <Rows title={t('The app')}>
    {phone.update ? (
      <Update phone={phone} update={phone.update} version={app.version} />
    ) : (
      <LinkRow
        icon={Smartphone}
        label={t('Sang for Android')}
        note={t('A version for trying out')}
        value={app.version}
        onClick={() => app.openSettings('app')}
      />
    )}
    <LinkRow
      icon={BatteryCharging}
      label={t('Stops with the screen off?')}
      note={t('Some phones close apps to save battery. Let Sang run without limits here')}
      onClick={() => app.openSettings('battery')}
    />
  </Rows>
);

function Update({ phone, update, version }: { phone: Native; update: NativeUpdate; version: string }) {
  const { note, press } = updateWords(useStore(update.state));
  return (
    <LinkRow
      icon={Smartphone}
      label={t('Sang for Android')}
      note={note}
      value={press ?? version}
      onClick={() => (press ? pressUpdate(phone) : void update.check())}
    />
  );
}
