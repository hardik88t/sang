import type { Native } from '@sang/bridge/web';
import { type Phrase, t } from '@sang/words';

// Picture in picture: the film in the system's own small window.

export type SmallRefused = 'wait' | 'video' | 'denied' | 'youtube';
const WORDS: Record<SmallRefused, Phrase> = {
  wait: 'Wait for the video to start, then try again',
  video: 'Picture-in-picture isn’t available for this video',
  denied: 'This browser didn’t allow picture-in-picture',
  youtube: 'Picture-in-picture isn’t supported for YouTube in this browser',
};
export const smallRefusal = (why: SmallRefused): string => t(WORDS[why]);

type SafariVideo = HTMLVideoElement & {
  webkitSupportsPresentationMode?(mode: string): boolean;
  webkitSetPresentationMode?(mode: 'picture-in-picture' | 'inline'): void;
  webkitPresentationMode?: string;
};

/**
 * `changed`: the film left the page for the small window, or came back. Never so in the Android app (`app`): there the
 * whole page becomes the small window, with the film in it (features/phone/useSmallWindow.ts).
 */
export function createSmallWindow(el: HTMLVideoElement, app: Native['pip'], changed: (on: boolean) => void) {
  const v = el as SafariVideo;
  const isOn = () => document.pictureInPictureElement === el || v.webkitPresentationMode === 'picture-in-picture';
  const tell = () => changed(isOn());
  const names = ['enterpictureinpicture', 'leavepictureinpicture', 'webkitpresentationmodechanged'];
  for (const n of names) el.addEventListener(n, tell);

  /** null: done. Otherwise why not. */
  async function toggle(): Promise<SmallRefused | null> {
    try {
      if (app) return (await app.enter()) ? null : 'denied';
      if (document.pictureInPictureElement === el) {
        await document.exitPictureInPicture();
        return null;
      }
      if (el.readyState === 0) return 'wait';
      if (document.pictureInPictureEnabled && el.requestPictureInPicture) {
        await el.requestPictureInPicture();
        return null;
      }
      if (!v.webkitSetPresentationMode || !v.webkitSupportsPresentationMode?.('picture-in-picture')) return 'video';
      v.webkitSetPresentationMode(isOn() ? 'inline' : 'picture-in-picture');
      return null;
    } catch (err) {
      return err instanceof DOMException && err.name === 'InvalidStateError' ? 'video' : 'denied';
    }
  }
  return {
    isOn,
    toggle,
    stop() {
      for (const n of names) el.removeEventListener(n, tell);
      if (isOn()) void toggle();
    },
  };
}
