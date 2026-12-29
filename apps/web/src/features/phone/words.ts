import type { UpdateState } from '@sang/bridge';

/** What a person reads about the app itself, and what a press does. */
export function updateWords({ state, version, required }: UpdateState): { note: string; press?: string } {
  switch (state) {
    case 'none':
      return { note: 'The newest version' };
    case 'found':
      return {
        note: required ? 'This version is too old for Sang' : `Version ${version ?? ''} is here`.replace('  ', ' '),
        press: 'Update',
      };
    case 'loading':
      return { note: 'Fetching the new version…' };
    case 'needs-permission':
      return { note: 'Allow Sang to install its own updates, then come back', press: 'Allow' };
    case 'ready':
      return { note: 'Android is installing it' };
    case 'failed':
      return { note: 'The update didn’t work', press: 'Try again' };
  }
}
