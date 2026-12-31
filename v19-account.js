/* Family Stream v19: one household login, then your usual PIN (added only). */
(function () {
  const KEY = 'fs-house';
  const get = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const put = v => { try { localStorage.setItem(KEY, v); } catch (e) {} };
  let gate = null;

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
      put(data.token); close();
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
    if (!data.profiles) open(!data.has_password);
  }

  // "Sign out of family" button at the bottom of the parent dashboard (this device only)
  setInterval(() => {
    const w = document.querySelector('#app .wrap'), bar = w && w.querySelector('.bar');
    if (!bar || !bar.textContent.includes('Parent dashboard') || w.querySelector('.fs-out')) return;
    w.append(h('p', { class: 'fs-out', style: 'text-align:center' }, h('button', { class: 'bad', onclick: () => {
      try { localStorage.removeItem(KEY); } catch (e) {}
      loginScreen();
      open(false);
    } }, 'Sign out of family')));
  }, 500);

  start();
})();
