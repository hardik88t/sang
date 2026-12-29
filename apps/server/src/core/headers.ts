// Owner: the sign-in thread. What the browser is told it may do on our pages. What isn't named here
// can't run or load, so a mistake somewhere else has little to work with.

const YOUTUBE = 'https://www.youtube-nocookie.com';

const MAY_LOAD: Record<string, readonly string[]> = {
  'default-src': ["'none'"],
  'base-uri': ["'none'"],
  'object-src': ["'none'"],
  'form-action': ["'self'"],
  // Nobody may show Sang inside their own page and lead someone's press onto it.
  'frame-ancestors': ["'none'"],
  // Others' scripts are named to their path: a whole site could hold anything.
  'script-src': [
    "'self'",
    "'sha256-A0K5tQwo90xm8iT2x553oNYfkEx200/CS9u487EOQ1k='", // the page's own first script: apps/web/src/app/early.js
    "'wasm-unsafe-eval'", // converters that run on the device are WebAssembly
    'https://www.youtube.com/iframe_api',
    'https://www.youtube.com/s/player/',
    'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js',
    'https://www.gstatic.com/cast/sdk/libs/sender/1.0/cast_framework.js',
    'https://www.gstatic.com/eureka/clank/',
  ],
  'style-src': ["'self'", "'unsafe-inline'"], // positions and sizes are set from code
  'img-src': [
    ...["'self'", 'data:', 'blob:'],
    ...['https://i.ytimg.com', 'https://drive.google.com', 'https://lh3.googleusercontent.com'],
  ],
  // A film can be on any site someone has a link to.
  'media-src': ["'self'", 'blob:', 'https:'],
  'connect-src': ["'self'", 'https:'],
  'worker-src': ["'self'", 'blob:'],
  'frame-src': [YOUTUBE],
  'font-src': ["'self'"],
  'manifest-src': ["'self'"],
};

const OURS = '(self)';
const FILMS = `(self "${YOUTUBE}")`;
const MAY_USE = {
  camera: OURS,
  microphone: OURS,
  'screen-wake-lock': OURS,
  autoplay: FILMS,
  'encrypted-media': FILMS,
  fullscreen: FILMS,
  'picture-in-picture': FILMS,
  'display-capture': '()',
  geolocation: '()',
  hid: '()',
  midi: '()',
  payment: '()',
  serial: '()',
  usb: '()',
};
const permissions = Object.entries(MAY_USE)
  .map(([name, who]) => `${name}=${who}`)
  .join(', ');

/** The Android app plays saved films from a small server inside itself, on this device only. */
const APP_FILMS = 'http://127.0.0.1:*';

/** The app says so in its name and in a cookie: what a service worker asks for goes by the phone's own name. */
const isApp = ({ headers }: Request) =>
  /\bSangApp\/\d/.test(headers.get('user-agent') ?? '') || /(^|; )sang-app=\d/.test(headers.get('cookie') ?? '');

export function contentPolicy(request: Request): string {
  const url = new URL(request.url);
  const app = isApp(request) ? [APP_FILMS] : [];
  const more: Record<string, readonly string[]> = {
    // Older Safari doesn't count a socket to the same host as 'self'.
    'connect-src': [`${url.protocol === 'http:' ? 'ws' : 'wss'}://${url.host}`, ...app],
    'media-src': app,
  };
  return Object.entries(MAY_LOAD)
    .map(([what, from]) => [what, ...from, ...(more[what] ?? [])].join(' '))
    .join('; ');
}

export const pageHeaders = (request: Request): Record<string, string> => ({
  'x-content-type-options': 'nosniff',
  'content-security-policy': contentPolicy(request),
  // YouTube and Google Drive only play for a page that says where it is. The site is enough: a whole address may hold
  // a link that someone shared, and would then stand in our own logs with every request the page makes.
  'referrer-policy': 'strict-origin',
  'permissions-policy': permissions,
  'strict-transport-security': 'max-age=31536000',
  // Casting opens a window of Google's that has to answer us.
  'cross-origin-opener-policy': 'same-origin-allow-popups',
  // `no-transform`: Cloudflare would add a counting script of its own, which the policy above turns away.
  'cache-control': 'no-cache, no-transform',
});
