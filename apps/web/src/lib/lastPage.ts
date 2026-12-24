/** The last page that wasn't a watch page, so the mini player goes back to where the room was opened from. */
let last = '/';

export const rememberPage = (href: string): void => {
  last = href;
};

export const pageBeforeWatch = (): string => last;
