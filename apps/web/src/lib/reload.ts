// Pulling a page down to load it again is the browser's own gesture. It stays
// where loading again loses nothing, and is off everywhere else (index.css,
// `data-pull-reload`): in a room, while a room or call runs in the mini player,
// in the solo player and on the sign-in page. A sheet or half-typed text turns
// it off too; the stylesheet sees those itself.
const PAGES = [/^\/$/, /^\/(library|libraries|saved|settings|admin)\/?$/, /^\/rooms(\/[a-z0-9-]+)?\/?$/, /^\/playlist\/[a-z0-9-]+\/?$/, /^\/video\/[A-Za-z0-9_~-]+\/?$/];

export const mayPullToReload = (pathname: string, watching: boolean) => !watching && PAGES.some((p) => p.test(pathname));
