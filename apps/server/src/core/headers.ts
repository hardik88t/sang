/** The headers of every page. What a page may load is named here and nowhere else. */
export function pageHeaders(request: Request): Record<string, string> {
  // The Android app hands saved films to the page from the phone itself.
  const phone = /\bSangApp\/\d+/.test(request.headers.get('user-agent') ?? '') ? ' http://127.0.0.1:*' : '';
  const csp = [
    "default-src 'self'",
    "script-src 'self' https://www.youtube.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    `media-src 'self' blob: https:${phone}`,
    `connect-src 'self' https:${phone}`,
    'frame-src https://www.youtube.com https://www.youtube-nocookie.com',
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  return {
    'content-security-policy': csp,
    // YouTube refuses to play for a page that doesn't say where it is.
    'referrer-policy': 'strict-origin-when-cross-origin',
    'x-content-type-options': 'nosniff',
    'permissions-policy':
      'camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()',
    'strict-transport-security': 'max-age=31536000',
    'cross-origin-opener-policy': 'same-origin-allow-popups',
    'cache-control': 'no-cache',
  };
}
