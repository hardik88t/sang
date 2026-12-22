// The hosted Sang's sign-in & invite sign-up page.
// Hosted Sang is account-only: sign in (or redeem a 1-time invite link) to enter.
const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const LOGIN_PAGE = ({ first = false, signups = false, invite = '', next = '' } = {}) => {
  const isSignup = first || Boolean(invite);
  const safeNext = typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '';
  const lead = first
    ? 'Make the first account: it runs this Sang. You need the setup code.'
    : invite
      ? 'You’ve been invited to Sang. Pick a username and password to join.'
      : 'Sign in to watch together, browse playlists, and join rooms.';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="dark light">
<title>Sang</title>
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<style>
  :root { color-scheme: dark light; --bg: #0b0b0f; --card: #14141d; --line: rgba(255,255,255,.12); --text: #f4f4f5; --dim: #a1a1aa; --accent: #ffb938; --accent-fg: #141218; }
  @media (prefers-color-scheme: light) { :root { --bg: #f8f8fa; --card: #fff; --line: rgba(0,0,0,.12); --text: #111116; --dim: #52525b; --accent: #e59400; --accent-fg: #fff; } }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 20px;
    background: radial-gradient(circle at 50% 0%, rgba(255,185,56,.12), transparent 55%), var(--bg);
    color: var(--text); font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  }
  form { width: min(360px, 100%); display: grid; gap: 12px; text-align: center; }
  img { width: 58px; height: 58px; margin: 0 auto 2px; border-radius: 14px; }
  h1 { margin: 0; font-size: 22px; letter-spacing: -.02em; }
  p { margin: 0; color: var(--dim); font-size: 13.5px; }
  .pw-wrap { position: relative; display: grid; }
  input {
    width: 100%; font: inherit; padding: 12px 14px; border-radius: 12px;
    border: 1px solid var(--line); background: var(--card); color: inherit;
  }
  .pw-wrap input { padding-right: 44px; }
  .pw-eye {
    position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
    width: 34px; height: 34px; border: 0; border-radius: 9px;
    background: none; color: var(--dim); cursor: pointer; font-size: 14px;
  }
  input:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .go {
    font: inherit; padding: 12px 14px; border-radius: 12px; border: 0;
    background: var(--accent); color: var(--accent-fg); font-weight: 700; cursor: pointer;
  }
  .go:disabled { opacity: .6; cursor: default; }
  .switch { background: none; border: 0; color: var(--accent); font: inherit; font-size: 13.5px; font-weight: 600; padding: 6px; cursor: pointer; }
  .badge { display: inline-block; margin: 0 auto; font-size: 12px; font-weight: 600; padding: 3px 10px; border-radius: 99px; background: rgba(255,185,56,.16); color: var(--accent); }
  #err { color: #f87171; min-height: 1.2em; font-size: 13px; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<form id="f">
  <img src="/icons/icon.svg" alt="">
  <h1>Sang</h1>
  ${invite ? '<span class="badge">One-time invite</span>' : ''}
  <p id="lead">${esc(lead)}</p>
  <input id="user" autocomplete="username" placeholder="Username" required autofocus autocapitalize="none" spellcheck="false">
  <div class="pw-wrap">
    <input id="pw" type="password" autocomplete="${isSignup ? 'new-password' : 'current-password'}" placeholder="Password" required minlength="8">
    <button type="button" class="pw-eye" id="eye" aria-label="Show password">👁</button>
  </div>
  <input id="code" placeholder="Setup code" autocomplete="off" ${first ? '' : 'hidden'}>
  <button class="go" id="go">${isSignup ? 'Create account' : 'Sign in'}</button>
  <button type="button" class="switch" id="mode" ${!first && !invite && signups ? '' : 'hidden'}>New here? Make an account</button>
  <p id="err" role="alert"></p>
</form>
<script>
let action = ${isSignup ? "'signup'" : "'login'"};
const invite = ${JSON.stringify(invite)};
const nextUrl = ${JSON.stringify(safeNext)};
const $ = (id) => document.getElementById(id);
$('eye').onclick = () => {
  const show = $('pw').type === 'password';
  $('pw').type = show ? 'text' : 'password';
  $('eye').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
};
$('mode').onclick = () => {
  action = action === 'login' ? 'signup' : 'login';
  $('go').textContent = action === 'login' ? 'Sign in' : 'Create account';
  $('mode').textContent = action === 'login' ? 'New here? Make an account' : 'Have an account? Sign in';
  $('pw').autocomplete = action === 'login' ? 'current-password' : 'new-password';
};
$('f').onsubmit = async (e) => {
  e.preventDefault();
  $('err').textContent = '';
  $('go').disabled = true;
  try {
    const res = await fetch('/api/auth/' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: $('user').value, password: $('pw').value, code: $('code').value, invite }),
    });
    if (res.ok) return location.replace(nextUrl || ('/' + location.search));
    $('err').textContent = (await res.json().catch(() => ({}))).error || 'That didn’t work';
  } catch {
    $('err').textContent = 'Can’t reach Sang';
  } finally {
    $('go').disabled = false;
  }
};
</script>
</body>
</html>
`;
};
