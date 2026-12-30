/** Each build of the app has a cache of its own, with this before its name. */
export const SHELLS = 'sang:shell:';
/** The last answers of the server. The page deletes them when someone signs out (app/whoIsHere.ts). */
export const ANSWERS = 'sang:answers';
/** What the Sang before this one kept at the same address. Every name of ours has a colon after `sang`. */
export const isBefore = (cache: string) => /^(sang-|watch-party-)/.test(cache);
/** What the page tells the service worker. */
export type Tell =
  /** Keep the whole app now, there's nothing better to do. */
  | 'fill'
  /** Films are kept on this device: what plays the difficult ones has to be here too. */
  | 'films'
  /** The page is of the build that waits, so that one may take over. */
  | 'take over';
