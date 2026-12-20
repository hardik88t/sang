// The hosted Sang's sign-in page. Joining a room needs no account (the room's
// link is the invite); signing in is for seeing the rooms and making new ones.
export const LOGIN_PAGE = ({ first, signups }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="dark light">
<title>Sang</title>
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<style>
  :root { color-scheme: dark light; --bg: #0f0f0f; --card: #1f1f1f; --line: #3f3f3f; --text: #f1f1f1; --dim: #aaa; }
  @media (prefers-color-scheme: light) { :root { --bg: #fff; --card: #f2f2f2; --line: #ccc; --text: #0f0f0f; --dim: #606060; } }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--bg); color: var(--text); font: 16px Roboto, system-ui, sans-serif; }
  form { width: min(340px, 88vw); display: grid; gap: 12px; text-align: center; }
  img { width: 64px; height: 64px; margin: 0 auto 4px; }
  h1 { margin: 0; font-size: 24px; }
  p { margin: 0; color: var(--dim); font-size: 14px; line-height: 1.4; }
  input, button { font: inherit; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--line); background: var(--card); color: inherit; }
  input:focus-visible, button:focus-visible { outline: 2px solid #3ea6ff; outline-offset: 2px; }
  button { background: #ffb938; color: #15131a; border: 0; font-weight: 600; cursor: pointer; }
  .switch { background: none; border: 0; color: #3ea6ff; font-weight: 500; padding: 4px; }
  #err { color: #ff6b6b; min-height: 1.2em; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<form id="f">
  <img src="/icons/icon.svg" alt="">
  <h1>Sang</h1>
  <p id="lead">${first ? 'Make the first account: it runs this Sang. You need the setup code.' : 'Sign in to see your rooms. To join a room, just open its link.'}</p>
  <input id="user" autocomplete="username" placeholder="Username" required autofocus autocapitalize="none" spellcheck="false">
  <input id="pw" type="password" autocomplete="${first ? 'new-password' : 'current-password'}" placeholder="Password" required minlength="8">
  <input id="code" placeholder="Setup code" autocomplete="off" ${first ? '' : 'hidden'}>
  <button id="go">${first ? 'Make the account' : 'Sign in'}</button>
  <button type="button" class="switch" id="mode" ${!first && signups ? '' : 'hidden'}>New here? Make an account</button>
  <p id="err" role="alert"></p>
</form>
<script>
let action = ${first ? "'signup'" : "'login'"};
const $ = (id) => document.getElementById(id);
$('mode').onclick = () => {
  action = action === 'login' ? 'signup' : 'login';
  $('go').textContent = action === 'login' ? 'Sign in' : 'Make the account';
  $('mode').textContent = action === 'login' ? 'New here? Make an account' : 'Have an account? Sign in';
  $('pw').autocomplete = action === 'login' ? 'current-password' : 'new-password';
};
$('f').onsubmit = async (e) => {
  e.preventDefault();
  $('err').textContent = '';
  try {
    const res = await fetch('/api/auth/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: $('user').value, password: $('pw').value, code: $('code').value }) });
    if (res.ok) return location.replace('/' + location.search);
    $('err').textContent = (await res.json().catch(() => ({}))).error || 'That didn’t work';
  } catch { $('err').textContent = 'Can’t reach Sang'; }
};
</script>
</body>
</html>
`;
