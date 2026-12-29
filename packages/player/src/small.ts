// Picture in picture: the film in the system's own small window.

export type SmallRefused = 'wait' | 'video' | 'denied' | 'youtube';
export const SMALL_WORDS: Record<SmallRefused, string> = {
  wait: 'Wait for the video to start, then try again.',
  video: 'Picture-in-picture isn’t available for this video.',
  denied: 'This browser didn’t allow picture-in-picture.',
  youtube: 'YouTube videos can’t go into picture-in-picture.',
};

type SafariVideo = HTMLVideoElement & {
  webkitSupportsPresentationMode?(mode: string): boolean;
  webkitSetPresentationMode?(mode: 'picture-in-picture' | 'inline'): void;
  webkitPresentationMode?: string;
};

export function createSmallWindow(el: HTMLVideoElement, changed: (on: boolean) => void) {
  const v = el as SafariVideo;
  const isOn = () => document.pictureInPictureElement === el || v.webkitPresentationMode === 'picture-in-picture';
  const tell = () => changed(isOn());
  const names = ['enterpictureinpicture', 'leavepictureinpicture', 'webkitpresentationmodechanged'];
  for (const n of names) el.addEventListener(n, tell);

  return {
    isOn,
    /** null: done. Otherwise why not. */
    async toggle(): Promise<SmallRefused | null> {
      try {
        if (document.pictureInPictureElement === el) { await document.exitPictureInPicture(); return null; }
        if (el.readyState === 0) return 'wait';
        if (document.pictureInPictureEnabled && el.requestPictureInPicture) { await el.requestPictureInPicture(); return null; }
        if (!v.webkitSetPresentationMode || !v.webkitSupportsPresentationMode?.('picture-in-picture')) return 'video';
        v.webkitSetPresentationMode(isOn() ? 'inline' : 'picture-in-picture');
        return null;
      } catch (err) {
        return (err as Error)?.name === 'InvalidStateError' ? 'video' : 'denied';
      }
    },
    async leave() { if (isOn()) await this.toggle(); },
    stop() { for (const n of names) el.removeEventListener(n, tell); },
  };
}
