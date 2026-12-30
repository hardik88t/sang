import { t } from '@sang/words';
import { say } from '@/ui';

/** Puts a link on the clipboard and says so. */
export async function copyLink(url: string, said: string) {
  try {
    await navigator.clipboard.writeText(url);
    say(said);
  } catch {
    say(url); // a browser that won't copy: it's there to be read
  }
}

/** The phone's own way to send a link; where there is none, it's copied. */
export async function sendLink(url: string, title: string, said: string) {
  if (canSend()) {
    try {
      return await navigator.share({ title, url });
    } catch (error) {
      if ((error as Error).name === 'AbortError') return; // they changed their mind
    }
  }
  await copyLink(url, said);
}
export const canSend = () => 'share' in navigator && matchMedia('(pointer: coarse)').matches;

/** The same for a page of ours. */
export const shareLink = (name: string, path: string, said: string) =>
  sendLink(`${location.origin}${path}`, t('{name} on Sang', { name }), said);
