/* Family Stream v19: one household login, then pick a profile (added only). */
(function () {
  const KEY = 'fs-house';
  const get = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const put = v => { try { localStorage.setItem(KEY, v); } catch (e) {} };
  let profiles = [], chosen = null, gate = null;

  function close() { if (gate) gate.remove(); gate = null; }
  function open(setup) {
    close();
    const field = (ph, type) => h('input', { type, placeholder: ph, autocapitalize: 'off', style: 'max-width:300px' });
    const a = setup ? field('Parent master password', 'password') : field('Username', 'text');
    const b = setup ? field('New family password (6+)', 'password') : field('Password', 'password');
    const err = h('p', { class: 'err' });
    const submit = async () => {
      err.textContent = 'Checking…';
      const { data, error } = setup
        ? await sb.rpc('household_set', { pw: a.value, new_password: b.value })
        : await sb.rpc('household_login', { uname: a.value, password: b.value });
      if (error || !data || data.error) { err.textContent = (data && data.error) || (error && error.message) || 'Could not sign in.'; return; }
      put(data.token); profiles = data.profiles; close();
    };
    gate = h('div', { class: 'overlay', style: 'z-index:60;background:#10242c' },
      h('h2', {}, setup ? 'Create the Druschfam password' : 'Sign in'), a, b, err,
      h('button', { class: 'go', onclick: submit }, setup ? 'Save password' : 'Sign in'));
    // stop typing here from reaching the PIN keypad
    gate.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && e.target.tagName === 'INPUT') submit(); });
    document.body.append(gate);
    setTimeout(() => a.focus(), 50);
  }

  async function start() {
    const { data, error } = await sb.rpc('household_status', { token: get() || '' });
    if (error || !data) return; // if the check fails, don't lock the family out
    if (data.profiles) profiles = data.profiles;
    else open(!data.has_password);
  }

  setInterval(() => {
    // show the profiles above the PIN keypad
    const pin = document.querySelector('#app .pin');
    if (pin && profiles.length && !pin.querySelector('.fs-who')) {
      chosen = null;
      const row = h('div', { class: 'fs-who', style: 'display:flex;flex-wrap:wrap;gap:8px;justify-content:center' },
        profiles.map(p => h('button', { class: 'mini', onclick: e => {
          chosen = p.id;
          row.querySelectorAll('button').forEach(x => { x.style.outline = ''; });
          e.currentTarget.style.outline = '3px solid #ffd54a';
        } }, p.name)));
      const title = pin.querySelector('h1');
      if (title) title.after(row); else pin.prepend(row);
    }
    // a PIN for a different profile than the one tapped goes back to the start
    if (me && chosen) {
      const wrong = me.id !== chosen;
      chosen = null;
      if (wrong) { loginScreen(); const x = document.querySelector('#app .pin .err'); if (x) x.textContent = 'That PIN is for a different profile.'; }
    }
  }, 300);

  start();
})();
