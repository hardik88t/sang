/** The last answers of the server. The page deletes them when someone signs out (app/queries.ts). */
export const ANSWERS = 'sang:answers';
/** What the page tells the service worker. */
export type Tell =
  /** Keep the whole app now, there's nothing better to do. */
  | 'fill'
  /** The page is of the build that waits, so that one may take over. */
  | 'take over';
