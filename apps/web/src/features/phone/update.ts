import type { UpdateState } from '@sang/bridge';
import type { Native } from '@sang/bridge/web';
import { t } from '@sang/words';
import { say } from '@/ui';
import { updateWords } from './words.ts';

/** Fetches and installs it, or goes to the switch in Android's settings that allows this. */
export function pressUpdate(phone: Native) {
  if (phone.update?.state.get().state === 'needs-permission') phone.app?.openSettings('install');
  else phone.update?.install().catch(() => say(t('The update didn’t work'), { bad: true }));
}

/** Says once that there is a new version, and what comes of it when somebody takes it. */
export function tellAboutUpdates(phone: Native) {
  const update = phone.update;
  if (!update) return;
  let told: UpdateState['state'] = 'none';
  const look = () => {
    const now = update.state.get();
    if (now.state === told) return;
    told = now.state;
    const { note, press } = updateWords(now);
    if (!press) return;
    say(now.state === 'found' && !now.required ? t('There is a new version of the app') : note, {
      action: { label: press, onClick: () => pressUpdate(phone) },
      bad: now.state === 'failed',
      // Too old to be used: nothing else helps.
      stay: now.required,
    });
  };
  update.state.subscribe(look);
  // The app looks again by itself each time somebody comes back to it.
  update.check().then(look, () => {});
}
