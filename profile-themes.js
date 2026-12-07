// profile-themes.js — Per-Profile Themes (Sunset, Forest, Ocean, Galaxy)
// Load in index.html right after app.js:
//   <script src="app.js"></script>
//   <script src="profile-themes.js"></script>

(() => {
  'use strict';

  const THEMES = {
    sunset: { name: 'Sunset', bg: '#381a14', surf: '#54261c', surf2: '#703325', gold: '#ff9f1c', ink: '#fff5ed' },
    forest: { name: 'Forest', bg: '#142b1d', surf: '#1f422c', surf2: '#2a593b', gold: '#95d5b2', ink: '#f2f8f4' },
    ocean:  { name: 'Ocean',  bg: '#0d263d', surf: '#153b5e', surf2: '#1d5080', gold: '#4cc9f0', ink: '#eef7ff' },
    galaxy: { name: 'Galaxy', bg: '#1c1333', surf: '#2b1d4f', surf2: '#3a276b', gold: '#c77dff', ink: '#f6f0ff' }
  };
  const LIST = Object.values(THEMES);
  const DEFAULT = THEMES.ocean;
  let activeId = null;

  function resolveTheme(raw) {
    if (!raw || typeof raw !== 'object') return DEFAULT;
    const key = String(raw.name || '').toLowerCase();
    if (THEMES[key]) return THEMES[key];
    return /^#[0-9a-f]{6}$/i.test(raw.bg) && /^#[0-9a-f]{6}$/i.test(raw.gold) ? raw : DEFAULT;
  }

  function apply(raw) {
    const t = resolveTheme(raw);
    const r = document.documentElement.style;
    r.setProperty('--bg', t.bg);
    r.setProperty('--surf', t.surf);
    r.setProperty('--surf2', t.surf2);
    r.setProperty('--gold', t.gold);
    r.setProperty('--ink', t.ink);

    let tag = document.getElementById('profile-theme-css');
    if (!tag) {
      tag = document.createElement('style');
      tag.id = 'profile-theme-css';
      document.head.appendChild(tag);
    }
    tag.textContent = `
      body {
        background: radial-gradient(1100px 560px at 8% -8%, ${t.surf} 0%, transparent 60%),
                    radial-gradient(900px 500px at 100% 0%, ${t.surf2} 0%, transparent 55%),
                    ${t.bg} !important;
        color: ${t.ink} !important;
      }
      .bar { background: ${t.bg}ee !important; }
      .card { background: ${t.surf} !important; }
      .card .th { background-color: ${t.surf2} !important; }
      button.go { background: ${t.gold} !important; color: #1a1200 !important; }
      .dots i.on { background: ${t.gold} !important; border-color: ${t.gold} !important; }
      .pill b { color: ${t.gold} !important; }
      input:focus, select:focus { border-color: ${t.gold} !important; }
    `;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t.bg);
  }

  async function save(pid, theme) {
    const t = resolveTheme(theme);
    const { error } = await sb.rpc('save_profile_theme', {
      pid,
      new_theme: t,
      input_pin: typeof sessionPin !== 'undefined' ? sessionPin : null,
      pw: typeof masterPw !== 'undefined' ? masterPw : null
    });
    if (error) return (typeof toast === 'function' ? toast : alert)('Could not save theme: ' + error.message);
    if (typeof me !== 'undefined' && me && me.id === pid) {
      me.theme = t;
      apply(t);
    }
    if (typeof toast === 'function') toast(`Saved ${t.name} theme`);
  }

  function makeSwatches(current, onPick) {
    const cur = resolveTheme(current);
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin-top:8px';
    LIST.forEach(t => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mini';
      b.style.cssText = `display:inline-flex;align-items:center;gap:6px;background:${t.surf};color:${t.ink};border:2px solid ${cur.name === t.name ? t.gold : 'rgba(255,255,255,.2)'}`;
      b.innerHTML = `<span style="width:11px;height:11px;border-radius:50%;background:${t.gold}"></span>${t.name}`;
      b.onclick = () => onPick(t, row);
      row.appendChild(b);
    });
    return row;
  }

  function openPicker() {
    if (typeof me === 'undefined' || !me || !me.id) return;
    document.getElementById('pt-modal')?.remove();
    const ov = document.createElement('div');
    ov.id = 'pt-modal';
    ov.className = 'overlay';
    ov.style.zIndex = '60';
    const box = document.createElement('div');
    box.className = 'box';
    box.style.cssText = 'max-width:460px;width:92%;text-align:left';
    box.innerHTML = `<h2>🎨 ${me.name}'s Theme</h2>`;
    box.appendChild(makeSwatches(me.theme, async t => { await save(me.id, t); ov.remove(); }));
    const close = document.createElement('button');
    close.className = 'mini';
    close.style.marginTop = '14px';
    close.textContent = 'Close';
    close.onclick = () => ov.remove();
    box.appendChild(close);
    ov.appendChild(box);
    document.body.appendChild(ov);
  }

  new MutationObserver(() => {
    const user = typeof me !== 'undefined' ? me : null;
    if (user && user.id && activeId !== user.id) {
      activeId = user.id;
      apply(user.theme);
    } else if (!user && activeId !== null) {
      activeId = null;
      apply(DEFAULT);
    }

    if (user && user.id) {
      const barRow = document.querySelector('#app .wrap .bar .row');
      if (barRow && !document.getElementById('pt-btn')) {
        const b = document.createElement('button');
        b.id = 'pt-btn';
        b.className = 'mini';
        b.textContent = '🎨 Colors';
        b.onclick = openPicker;
        barRow.insertBefore(b, barRow.firstChild);
      }
    }

    const profBox = [...document.querySelectorAll('#app .wrap .box')]
      .find(b => b.querySelector('h3')?.textContent.trim() === 'Profiles and codes');
    if (profBox && !profBox.dataset.ptReady && typeof masterPw !== 'undefined' && masterPw) {
      profBox.dataset.ptReady = '1';
      sb.rpc('admin_list_profiles', { pw: masterPw }).then(({ data }) => {
        if (!Array.isArray(data)) return;
        const cards = [...profBox.querySelectorAll('.box')];
        data.forEach((p, idx) => {
          const card = cards[idx];
          if (!card) return;
          card.appendChild(makeSwatches(p.theme, async (t, row) => {
            p.theme = t;
            await save(p.id, t);
            row.replaceWith(makeSwatches(t, arguments.callee));
          }));
        });
      });
    }
  }).observe(document.body, { childList: true, subtree: true });
})();
