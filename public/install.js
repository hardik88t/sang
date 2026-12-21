// "Install Sang": shows the install buttons only when installing is possible.
// On Android it explains Chrome's home-screen shortcut instead (see below).
// Chrome, Edge and Android hand us an install prompt (caught early by a line in
// each page's <head>, as window.__sangInstall); iPhone and iPad have none, so
// there the button explains Share → Add to Home Screen. Once Sang runs as an
// installed app, or has just been installed, the buttons go away.
const standalone = () =>
  matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
const android = /Android/.test(navigator.userAgent);
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const buttons = [];
let prompt = window.__sangInstall || null;

function update() {
  const can = !standalone() && (prompt || ios || android);
  for (const b of buttons) b.hidden = !can;
}

const IOS_STEPS = `<b>Install Sang</b>
  <ol>
    <li>Tap <b>Share</b> <span aria-hidden="true">(the square with an arrow)</span> in Safari’s toolbar.</li>
    <li>Choose <b>Add to Home Screen</b>.</li>
  </ol>
  <p class="muted small">In Chrome on iPhone, Share is at the top right.</p>`;

// Android builds an installed app on Google's servers, which can't reach a
// private tailnet address on port 8443, so "Installing Sang…" never finishes.
// A home-screen shortcut is made on the phone itself and opens Sang the same way.
const ANDROID_STEPS = `<b>Add Sang to your home screen</b>
  <ol>
    <li>Tap <b>⋮</b> at the top right of Chrome.</li>
    <li>Tap <b>Add to home screen</b>.</li>
    <li>Choose <b>Create shortcut</b>, not Install, then <b>Add</b>.</li>
  </ol>
  <p class="muted small">It gets the Sang icon and name. If an earlier install is stuck on “Installing Sang…”, you can ignore that notification.</p>`;

function hint(html) {
  let d = document.getElementById('install-hint');
  if (!d) {
    d = document.createElement('dialog');
    d.id = 'install-hint';
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    document.body.append(d);
  }
  d.innerHTML = `<form method="dialog">${html}<div class="actions"><button class="pill accent">OK</button></div></form>`;
  if (!d.open) d.showModal();
}

const tailnetHost = () => /\.ts\.net$/i.test(location.hostname);

async function install() {
  if (prompt && !(android && tailnetHost())) {
    const p = prompt;
    prompt = null;            // a prompt can be shown once
    p.prompt();
    try { await p.userChoice; } catch {}
    update();
  } else if (android) {
    hint(ANDROID_STEPS);
  } else if (ios) {
    hint(IOS_STEPS);
  }
}

export function installButton(el) {
  if (!el) return;
  buttons.push(el);
  el.addEventListener('click', install);
  update();
}

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; update(); });
window.addEventListener('sang-install', () => { prompt = window.__sangInstall; update(); });
window.addEventListener('appinstalled', () => { prompt = null; for (const b of buttons) b.hidden = true; });
matchMedia('(display-mode: standalone)').addEventListener?.('change', update);
