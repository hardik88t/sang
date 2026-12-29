import { say } from '@/ui';

/** The phone's own way to send a link; where there is none, it's copied. */
export async function shareLink(name: string, path: string, copied: string) {
  const url = `${location.origin}${path}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      return await navigator.share({ title: `${name} on Sang`, url });
    } catch (error) {
      if ((error as Error).name === 'AbortError') return; // they changed their mind
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    say(copied);
  } catch {
    say(url); // a browser that won't copy: it's there to be read
  }
}
