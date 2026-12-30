import type { UpdateState } from '@sang/bridge';
import { t } from '@sang/words';

/** What a person reads about the app itself, and what a press does. */
export function updateWords({ state, version, required }: UpdateState): { note: string; press?: string } {
  switch (state) {
    case 'none':
      return { note: t('The newest version') };
    case 'found':
      return {
        note: required
          ? t('This version is too old for Sang')
          : version
            ? t('Version {version} is here', { version })
            : t('A new version is here'),
        press: t('Update'),
      };
    case 'loading':
      return { note: t('Fetching the new version…') };
    case 'needs-permission':
      return { note: t('Allow Sang to install its own updates, then come back'), press: t('Allow') };
    case 'ready':
      return { note: t('Android is installing it') };
    case 'failed':
      return { note: t('The update didn’t work'), press: t('Try again') };
  }
}
