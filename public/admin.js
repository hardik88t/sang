// Mobile-first Admin Console for the hosted Sang (shown only when /api/me says
// user.admin === true). Everything is enforced on the server in /api/admin/*.
export function mountAdmin(root, { onToast }) {
  if (!root) return null;
  let state = null;
  let busy = false;

  const post = async (url, body = {}) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  };

  async function load() {
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      if (!res.ok) return;
      state = await res.json();
      render();
    } catch { /* offline */ }
  }

  function row(left, right) {
    const d = document.createElement('div');
    d.className = 'adm-row';
    d.append(left, right);
    return d;
  }

  function btn(label, cls, onclick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.disabled = busy;
    b.onclick = onclick;
    return b;
  }

  function render() {
    if (!state) return;
    root.innerHTML = '';

    // Stats strip
    const stats = document.createElement('div');
    stats.className = 'adm-stats';
    const liveCount = state.rooms.filter((r) => r.people > 0).length;
    for (const [n, label] of [[state.users.length, 'Users'], [liveCount, 'Live rooms'], [state.libraries, 'Libraries']]) {
      const c = document.createElement('div');
      c.className = 'adm-stat';
      c.innerHTML = `<b>${n}</b><span>${label}</span>`;
      stats.append(c);
    }
    root.append(stats);

    // Sign-ups & 1-time invite links
    const acc = document.createElement('div');
    acc.className = 'adm-card';
    const accH = document.createElement('h3');
    accH.textContent = 'Access & Invites';
    acc.append(accH);

    const openLabel = document.createElement('span');
    openLabel.innerHTML = `<b>Open public sign-ups</b><small>${state.signups === 'open' ? 'Anyone can make an account' : 'Closed — invite link only'}</small>`;
    const toggleSignups = btn(state.signups === 'open' ? 'Open' : 'Closed', state.signups === 'open' ? 'pill accent small' : 'pill small', async () => {
      try {
        busy = true;
        const next = state.signups === 'open' ? 'closed' : 'open';
        await post('/api/admin/settings', { signups: next });
        onToast?.(next === 'open' ? 'Public sign-ups opened' : 'Public sign-ups closed');
        await load();
      } catch (e) { onToast?.(e.message); } finally { busy = false; render(); }
    });
    acc.append(row(openLabel, toggleSignups));

    const invLabel = document.createElement('span');
    invLabel.innerHTML = '<b>One-time invite link</b><small>Valid 24 hours · creates 1 user account</small>';
    const makeInv = btn('+ Create & Copy', 'pill accent small', async () => {
      try {
        busy = true;
        const inv = await post('/api/admin/invites', {});
        try { await navigator.clipboard.writeText(inv.url); onToast?.('Invite link copied (valid 24h)'); }
        catch { onToast?.(inv.url); }
        await load();
      } catch (e) { onToast?.(e.message); } finally { busy = false; render(); }
    });
    acc.append(row(invLabel, makeInv));

    for (const inv of state.invites) {
      const left = document.createElement('span');
      left.innerHTML = `<code class="adm-code">${inv.code.slice(0, 10)}…</code><small>Unused invite</small>`;
      const acts = document.createElement('span');
      acts.className = 'adm-acts';
      acts.append(
        btn('Copy', 'pill small', async () => {
          const url = `${location.origin}/invite/${inv.code}`;
          try { await navigator.clipboard.writeText(url); onToast?.('Invite link copied'); } catch { onToast?.(url); }
        }),
        btn('Revoke', 'pill small danger', async () => {
          try { await post(`/api/admin/invites/${inv.code}/delete`); await load(); } catch (e) { onToast?.(e.message); }
        }),
      );
      acc.append(row(left, acts));
    }
    root.append(acc);

    // Live rooms
    const roomsCard = document.createElement('div');
    roomsCard.className = 'adm-card';
    const rH = document.createElement('h3');
    rH.textContent = 'Rooms';
    roomsCard.append(rH);
    if (!state.rooms.length) {
      const p = document.createElement('p');
      p.className = 'muted small';
      p.textContent = 'No rooms created yet.';
      roomsCard.append(p);
    }
    for (const r of state.rooms) {
      const left = document.createElement('span');
      left.innerHTML = `<b>${r.name}</b><small>${r.people ? `${r.people} watching · ${r.watching || 'idle'}` : 'Empty'}</small>`;
      const acts = document.createElement('span');
      acts.className = 'adm-acts';
      for (const m of r.members || []) {
        acts.append(btn(`Kick ${m.name}`, 'pill small danger', async () => {
          try { await post(`/api/admin/rooms/${r.id}/kick`, { id: m.id, minutes: 10 }); onToast?.(`Kicked ${m.name} for 10m`); await load(); }
          catch (e) { onToast?.(e.message); }
        }));
      }
      acts.append(btn('Delete', 'pill small danger', async (ev) => {
        const b = ev.currentTarget;
        if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Sure?'; setTimeout(() => { delete b.dataset.armed; b.textContent = 'Delete'; }, 3500); return; }
        try { await post(`/api/rooms/${r.id}/delete`); onToast?.(`Deleted ${r.name}`); await load(); } catch (e) { onToast?.(e.message); }
      }));
      roomsCard.append(row(left, acts));
    }
    root.append(roomsCard);

    // Users
    const usersCard = document.createElement('div');
    usersCard.className = 'adm-card';
    const uHead = document.createElement('div');
    uHead.className = 'adm-row';
    const uH = document.createElement('h3');
    uH.textContent = 'Accounts';
    uHead.append(uH, btn('+ Add user', 'pill accent small', () => { form.hidden = !form.hidden; }));
    usersCard.append(uHead);

    const form = document.createElement('form');
    form.className = 'adm-form';
    form.hidden = true;
    form.innerHTML = '<input name="u" placeholder="Username" required minlength="2" maxlength="24" autocapitalize="none"><input name="p" type="password" placeholder="Password (8+ chars)" required minlength="8"><button class="pill accent small">Create</button>';
    form.onsubmit = async (e) => {
      e.preventDefault();
      try {
        await post('/api/admin/users', { username: form.u.value, password: form.p.value });
        form.reset();
        form.hidden = true;
        onToast?.('User created');
        await load();
      } catch (err) { onToast?.(err.message); }
    };
    usersCard.append(form);

    for (const u of state.users) {
      const left = document.createElement('span');
      left.innerHTML = `<b>${u.username}${u.role === 'admin' ? ' · admin' : ''}</b><small>${u.sessions} active session${u.sessions === 1 ? '' : 's'}</small>`;
      const acts = document.createElement('span');
      acts.className = 'adm-acts';
      acts.append(btn('Sign out', 'pill small', async () => {
        try { await post(`/api/admin/users/${u.id}/revoke`); onToast?.(`Signed out ${u.username}`); await load(); } catch (e) { onToast?.(e.message); }
      }));
      if (u.role !== 'admin') {
        acts.append(btn('Delete', 'pill small danger', async (ev) => {
          const b = ev.currentTarget;
          if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Sure?'; setTimeout(() => { delete b.dataset.armed; b.textContent = 'Delete'; }, 3500); return; }
          try { await post(`/api/admin/users/${u.id}/delete`); onToast?.(`Deleted ${u.username}`); await load(); } catch (e) { onToast?.(e.message); }
        }));
      }
      usersCard.append(row(left, acts));
    }
    root.append(usersCard);

    // Site switches
    const swCard = document.createElement('div');
    swCard.className = 'adm-card';
    const swH = document.createElement('h3');
    swH.textContent = 'Site Switches';
    swCard.append(swH);
    for (const [key, label] of [['videoCalls', 'Calls (video + voice)'], ['voiceChat', 'Voice chat'], ['chat', 'Live chat']]) {
      const on = Boolean(state.switches[key]);
      const left = document.createElement('span');
      left.innerHTML = `<b>${label}</b>`;
      swCard.append(row(left, btn(on ? 'On' : 'Off', on ? 'pill accent small' : 'pill small', async () => {
        try { await post('/api/admin/settings', { switches: { [key]: !on } }); await load(); } catch (e) { onToast?.(e.message); }
      })));
    }
    root.append(swCard);
  }

  return { load };
}
