/* Family Stream v15: TV-friendly PIN lock screen (added only; only when TV mode is on: ?tv=on) */
(function () {
  let tv = /[?&]tv=on/.test(location.search);
  try { const q = new URLSearchParams(location.search).get('tv'); if (q) localStorage.setItem('fs-tv', q); tv = localStorage.getItem('fs-tv') === 'on'; } catch (e) {}
  if (!tv) return;

  const css = document.createElement('style');
  css.textContent = '#app .pin #v12-code{display:none!important}' +
    '#app .pin .keys button{font-size:2rem;min-height:72px}' +
    '#app .pin button:focus{outline:6px solid #ffd54a;outline-offset:2px;transform:scale(1.08)}';
  document.head.append(css);

  const keys = () => document.querySelector('#app .pin .keys');
  let seen = null;
  new MutationObserver(() => {
    const k = keys();
    if (!k) { seen = null; return; }
    // bring back the Parent sign-in button if the one-box login hid it
    k.parentElement.querySelectorAll('button').forEach(b => {
      if (!/parent sign-in/i.test(b.textContent)) return;
      const w = b.parentElement.tagName === 'P' ? b.parentElement : b;
      if (w.style.display === 'none') w.style.display = '';
    });
    if (k !== seen) { seen = k; const f = k.querySelector('button'); if (f) f.focus(); }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });

  // remote arrows move between buttons; number keys type the PIN
  document.addEventListener('keydown', e => {
    const k = keys();
    if (!k || document.querySelector('.overlay')) return;
    if (/^\d$/.test(e.key)) {
      const b = k.querySelector('button[aria-label="' + e.key + '"]');
      if (b) { e.preventDefault(); b.click(); }
      return;
    }
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!dir) return;
    const all = [...document.querySelectorAll('#app .pin button')].filter(b => b.offsetParent);
    const mid = b => { const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    e.preventDefault();
    if (!all.includes(document.activeElement)) { if (all[0]) all[0].focus(); return; }
    const [x, y] = mid(document.activeElement);
    let best = null, score = Infinity;
    all.forEach(b => {
      const [bx, by] = mid(b), along = (bx - x) * dir[0] + (by - y) * dir[1], across = Math.abs((bx - x) * dir[1]) + Math.abs((by - y) * dir[0]);
      if (along > 5 && along + across * 3 < score) { score = along + across * 3; best = b; }
    });
    if (best) best.focus();
  }, true);
})();
