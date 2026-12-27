/* Family Stream v12 add-ons (added only; nothing in app.js is edited).
   Look changes (calm mode, single login box) stay OFF until you approve them.
   Preview on one device: open the app with ?preview=calm,login  (turn off with ?preview=off) */
(function () {
  const ENABLED = { calm: true, login: true, kididea: false, ytstrict: true, failsafe: true }; // approved by Chelsea

  /* ---------- preview switch ---------- */
  try {
    const q = new URLSearchParams(location.search).get('preview');
    if (q !== null) localStorage.setItem('fs-v12-preview', q === 'off' ? '' : q);
  } catch (e) {}
  const flags = Object.assign({}, ENABLED);
  const on = (k) => { try { return flags[k] || (localStorage.getItem('fs-v12-preview') || '').split(',').includes(k); } catch (e) { return flags[k]; } };
  const call = (fn, a) => sb.rpc(fn, Object.assign({ pw: masterPw }, a || {})).then((r) => { if (r.error) throw r.error; return r.data; });

  /* ---------- SECURITY: code scanner, network guard, link checker ---------- */
  const SAFE_HOSTS = ['commons.wikimedia.org', 'upload.wikimedia.org', 'i.ytimg.com', 'www.youtube.com', 'www.youtube-nocookie.com', 'youtu.be', 'ntfy.sh', '04i9-pixel.github.io', 'cdn.jsdelivr.net'];
  const hostOk = (h2) => { try { return SAFE_HOSTS.includes(h2) || /\.supabase\.co$/.test(h2) || h2 === location.hostname || h2 === new URL(sb.supabaseUrl).hostname; } catch (e) { return false; } };
  function scanCode(code) {
    const f = [], add = (level, msg) => f.push({ level, msg }); code = String(code || '');
    (code.match(/https?:\/\/[^\s'"`)<>]+/g) || []).forEach((u) => { try { const x = new URL(u).hostname; if (!hostOk(x)) add('high', 'talks to an outside website (' + x + ')'); } catch (e) {} });
    if (/\beval\s*\(|new\s+Function|Function\s*\(/.test(code)) add('high', 'builds hidden code while running');
    if (/document\.cookie/.test(code)) add('high', 'reads browser cookies');
    if (/<script|createElement\(\s*['"]script|\bimport\s*\(|\.src\s*=\s*['"`]https?:/.test(code)) add('high', 'loads outside code or files');
    if (/XMLHttpRequest|sendBeacon|WebSocket|new\s+Image\s*\(/.test(code)) add('high', 'has a way to send data out');
    if (/atob\(|fromCharCode|\\x[0-9a-fA-F]{2}|\\u00[0-9a-fA-F]{2}/.test(code)) add('high', 'contains scrambled text');
    if (/masterPw/.test(code) && /(location\.|window\.open|\.href\s*=)/.test(code)) add('high', 'could send the parent password out');
    if (/fetch\s*\(/.test(code) && !/supabaseUrl/.test(code)) add('medium', 'makes web requests');
    if (/innerHTML\s*=|outerHTML\s*=|document\.write/.test(code)) add('medium', 'writes raw HTML to the page');
    if (/window\.open|location\.(href|assign|replace)/.test(code)) add('medium', 'can open other pages');
    if (/localStorage|sessionStorage|indexedDB|serviceWorker|caches\./.test(code)) add('medium', 'stores or reads data on the device');
    if (/pin_code|login_pin/.test(code)) add('medium', 'touches kids\u2019 PIN codes');
    const level = f.some((x) => x.level === 'high') ? 'high' : f.length ? 'medium' : 'ok';
    return { level, findings: f };
  }
  const gtext = (sc) => sc.findings.map((x) => x.msg).join('; ');
  window.__fsBlocked = window.__fsBlocked || [];
  const blockLog = (why, u) => { window.__fsBlocked.push({ t: new Date().toISOString(), why, u: String(u).slice(0, 120) }); console.warn('Family Stream protection blocked:', why, u); };
  const fromAddon = () => /runAddon|eval at|eval code|anonymous@/.test(new Error().stack || '');
  const urlHost = (u) => { try { return new URL(u, location.href).hostname; } catch (e) { return ''; } };
  if (!window.__fsGuard && window.fetch && window.XMLHttpRequest) {
    window.__fsGuard = true;
    const _fetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const u = typeof input === 'string' ? input : (input && input.url) || '';
      const body = init && typeof init.body === 'string' ? init.body : '';
      const leak = typeof masterPw === 'string' && masterPw && (String(u).includes(masterPw) || body.includes(masterPw));
      if (!hostOk(urlHost(u)) && (leak || fromAddon())) { blockLog(leak ? 'password leak' : 'add-on request', u); return Promise.reject(new Error('Blocked by Family Stream protection')); }
      return _fetch(input, init);
    };
    const _open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u) { if (!hostOk(urlHost(u)) && fromAddon()) { blockLog('add-on request', u); throw new Error('Blocked by Family Stream protection'); } return _open.apply(this, arguments); };
    if (navigator.sendBeacon) { const _sb = navigator.sendBeacon.bind(navigator); navigator.sendBeacon = function (u, d) { if (!hostOk(urlHost(u))) { blockLog('beacon', u); return false; } return _sb(u, d); }; }
  }
  function linkProblem(u) {
    if (!u) return null; let x;
    try { x = new URL(u, location.href); } catch (e) { return ['high', 'not a valid link']; }
    if (!/^https?:$/.test(x.protocol)) return ['high', 'unsafe link type (' + x.protocol + ')'];
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(x.hostname)) return ['high', 'points to a raw IP address'];
    if (/^(bit\.ly|tinyurl\.com|t\.co|goo\.gl|is\.gd|ow\.ly|cutt\.ly|rebrand\.ly|shorturl\.at)$/i.test(x.hostname)) return ['high', 'shortened link hides where it goes'];
    if (x.protocol === 'http:') return ['low', 'not secure (http)'];
    return null;
  }

  /* ---------- 1. kids never see held (AI / needs-review) or too-advanced videos ---------- */
  const _loadMedia = loadMedia;
  loadMedia = async function () {
    await _loadMedia.apply(this, arguments);
    if (me && !me.is_parent) {
      media = (media || []).filter((m) => !m.held && (me.level == null || (m.min_level || 1) <= me.level));
    }
  };

  /* ---------- 2. YouTube lock for kids: no keyboard shortcuts, no title links, no end-screen hopping (fullscreen allowed) ---------- */
  const _playYouTube = playYouTube;
  playYouTube = async function (m, yid) {
    const kid = me && !me.is_parent;
    if (kid) {
      try {
        await loadYT();
        if (!YT.Player.__v12) {
          const Orig = YT.Player;
          const W = function (el, opts) {
            opts = opts || {}; if (window.__fsStart && window.__fsNow && opts.videoId === window.__fsNow.yid) { opts.playerVars = Object.assign({ start: Math.floor(window.__fsStart) }, opts.playerVars); window.__fsStart = 0; }
            opts.playerVars = Object.assign({}, opts.playerVars, { fs: 1, disablekb: 1, rel: 0, iv_load_policy: 3, cc_load_policy: 0 });
            opts.events = opts.events || {};
            const prev = opts.events.onStateChange;
            opts.events.onStateChange = (ev) => { if (ev.data === 0) { try { ev.target.stopVideo(); } catch (e) {} } if (prev) prev(ev); };
            const holder = typeof el === 'string' ? document.getElementById(el) : el;
            if (flags.ytstrict && holder && holder.tagName !== 'IFRAME' && opts.videoId) {
              const pv = Object.assign({ enablejsapi: 1, origin: location.origin }, opts.playerVars);
              const f = document.createElement('iframe');
              f.src = 'https://www.youtube-nocookie.com/embed/' + opts.videoId + '?' + Object.keys(pv).map((k) => k + '=' + encodeURIComponent(pv[k])).join('&');
              f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
              f.setAttribute('allow', 'autoplay; encrypted-media; fullscreen');
              f.setAttribute('allowfullscreen', '');
              f.style.cssText = 'width:100%;height:100%;border:0;display:block';
              holder.replaceWith(f);
              return new Orig(f, { events: opts.events });
            }
            return new Orig(el, opts);
          };
          W.__v12 = true; Object.keys(Orig).forEach((k) => { W[k] = Orig[k]; }); W.prototype = Orig.prototype;
          YT.Player = W;
        }
      } catch (e) {}
    }
    if (kid) window.__fsNow = { m, yid };
    const r = await _playYouTube.apply(this, arguments);
    if (kid) setTimeout(shieldPlayer, 400);
    return r;
  };
  function shieldPlayer() {
    const frame = document.querySelector('#app .ytframe') || document.querySelector('#app .wrap div[style*="aspect-ratio"]');
    if (!frame) return;
    document.querySelectorAll('.v12-shield').forEach((x) => x.remove());
    frame.style.position = 'relative';
    const mk = (css) => { const d = document.createElement('div'); d.className = 'v12-shield'; d.style.cssText = 'position:absolute;z-index:5;background:transparent;' + css; return d; };
    const f = frame.querySelector('iframe');
    if (f) { f.setAttribute('allowfullscreen', ''); const al = f.getAttribute('allow') || ''; if (!/fullscreen/.test(al)) f.setAttribute('allow', (al ? al + '; ' : '') + 'fullscreen'); }
    if (f && flags.ytstrict && !f.hasAttribute('sandbox')) { f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation'); f.src = f.src + (f.src.indexOf('disablekb') < 0 ? '&disablekb=1' : ''); }
  }

  /* ---------- 3. parent dashboard: held-video review + ideas box ---------- */
  const _dashboard = dashboard;
  dashboard = async function () {
    const r = await _dashboard.apply(this, arguments);
    try { addDashBoxes(); } catch (e) { console.error(e); }
    return r;
  };
  function addDashBoxes() {
    const wrap = document.querySelector('#app .wrap'); if (!wrap) return;
    const first = wrap.querySelector('.box');
    [lookBox, checkBox, heldBox, secBox, browseBox, queueBox, featuresBox, ideasBox].forEach((fn) => { const b = fn(); if (b && !document.getElementById(b.id)) { first ? wrap.insertBefore(b, first) : wrap.append(b); } });
    try { addDurationPicker(); } catch (e) { console.error(e); }
  }
  function swap(id, fn) { const old = document.getElementById(id); if (old) old.replaceWith(fn()); }

  const AI_WORDS = /\b(ai[- ]generated|made (with|by|using) ai|ai voice|ai art|ai animation|ai story|text[- ]to[- ]video|synthetic voice|sora|veo ?\d?|midjourney|runway ?ml|ai slop)\b/i;
  const ATTN_WORDS = /\b(prank|challenge|mukbang|gore|horror|scary|killer|roast|exposed|drama|reaction)\b/i;
  function heldBox() {
    const items = (media || []).filter((m) => m.held);
    const ai = items.filter((m) => m.held_reason === 'Looks AI-generated');
    const status = h('small', { style: 'display:block;color:var(--dim);margin:8px 0' }, 'The background check also runs by itself every 2 hours and sends you a notification.');
    const scan = h('button', { class: 'go', onclick: async () => {
      scan.disabled = true; let n = 0, a = 0;
      try {
        const todo = (media || []).filter((m) => !m.held && (AI_WORDS.test(m.title + ' ' + m.creator + ' ' + (m.topic || '')) || ATTN_WORDS.test(m.title + ' ' + m.creator + ' ' + (m.topic || ''))));
        for (const m of todo) {
          const isAi = AI_WORDS.test(m.title + ' ' + m.creator + ' ' + (m.topic || ''));
          await call('admin_hold_media', { mid: m.id, why: isAi ? 'Looks AI-generated' : 'Needs a parent look' }); n++; if (isAi) a++;
          status.textContent = 'Scanning… held ' + n + ' of ' + todo.length;
        }
        await loadMedia(); swap('v12-held', heldBox);
        const s2 = document.querySelector('#v12-held small'); if (s2) s2.textContent = 'Scan done. Checked ' + media.length + ' videos and held ' + n + ' (' + a + ' AI-looking).';
      } catch (e) { alert(e.message); scan.disabled = false; }
    } }, '🛡️ Scan all videos now');
    const rows = items.map((m) => h('tr', {},
      h('td', {}, h('div', {}, m.title), h('small', { style: 'color:var(--dim)' }, m.creator + ' · ' + (m.held_reason || 'Held'))),
      h('td', {}, h('button', { class: 'mini', onclick: async () => { try { await call('admin_set_held', { mid: m.id, hold: false }); await loadMedia(); swap('v12-held', heldBox); } catch (e) { alert(e.message); } } }, 'Keep'),
        ' ', h('button', { class: 'mini bad', onclick: async () => { if (!confirm('Delete ' + m.title + '?')) return; try { await call('admin_delete_media', { mid: m.id }); await loadMedia(); swap('v12-held', heldBox); } catch (e) { alert(e.message); } } }, 'Delete'))));
    return h('div', { class: 'box', id: 'v12-held' }, h('h3', {}, '🛡️ AI screening (' + items.length + ' held)'),
      h('div', { class: 'row' }, scan,
        ai.length ? h('button', { class: 'bad', onclick: async () => { if (!confirm('Delete all ' + ai.length + ' AI-looking videos?')) return; try { for (const m of ai) await call('admin_delete_media', { mid: m.id }); await loadMedia(); swap('v12-held', heldBox); } catch (e) { alert(e.message); } } }, 'Delete all ' + ai.length + ' AI-looking') : ''),
      status, h('small', { style: 'display:block;color:var(--dim);margin-bottom:8px' }, 'Kids cannot see held videos.'),
      items.length ? h('table', {}, ...rows) : h('small', {}, 'Nothing held right now.'));
  }

  const promptFor = (title, details) =>
    'I have a private family streaming web app (GitHub Pages + Supabase project lhsqnnieilouudduhfun). Files: index.html, app.js, v9-addons-11.js, v12-addons.js.\n' +
    'Rules: only ADD code (preferably in a new add-on file); do not change how the app looks without showing me first; show me any database change before running it; give me exact step-by-step upload instructions.\n' +
    'Feature I want: ' + title + (details ? '\nDetails: ' + details : '');
  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(() => toast('Copied. Paste it into a new chat.'));
    const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); try { document.execCommand('copy'); toast('Copied. Paste it into a new chat.'); } catch (e) {} t.remove();
  }
  function ideasBox() {
    const title = h('input', { placeholder: 'A feature or change you want' }), det = h('input', { placeholder: 'Details (optional)' });
    const list = h('div', {}, h('small', {}, 'Loading ideas…'));
    const draw = async () => {
      try {
        const ideas = await call('admin_list_ideas');
        list.replaceChildren(...(ideas.length ? ideas.map((i) => h('div', { style: 'border-top:1px solid var(--surf2);padding:8px 0' },
          h('div', {}, i.title + (i.requested_by ? '  · from ' + i.requested_by : '')), i.details ? h('small', { style: 'color:var(--dim)' }, i.details) : '',
          h('div', { class: 'row', style: 'margin:6px 0 0' },
            (() => { const s = h('select', { style: 'width:auto' }, ...['idea', 'planned', 'done', 'dropped'].map((x) => h('option', { value: x, ...(x === i.status ? { selected: '' } : {}) }, x))); s.addEventListener('change', () => call('admin_set_idea_status', { fid: i.id, st: s.value }).catch((e) => alert(e.message))); return s; })(),
            h('button', { class: 'mini go', onclick: () => call('admin_set_idea_status', { fid: i.id, st: 'planned' }).then(draw).catch((e) => alert(e.message)) }, '✅ Approve'),
            h('button', { class: 'mini bad', onclick: () => call('admin_set_idea_status', { fid: i.id, st: 'dropped' }).then(draw).catch((e) => alert(e.message)) }, '❌ Reject'),
            h('button', { class: 'mini', onclick: () => copy(promptFor(i.title, i.details)) }, 'Copy request for Claude')))) : [h('small', {}, 'No ideas yet.')]));
      } catch (e) { list.textContent = 'Could not load ideas: ' + e.message; }
    };
    const save = h('button', { class: 'go', onclick: async () => { if (!title.value.trim()) return; try { await call('admin_add_idea', { t: title.value.trim(), d: det.value.trim() || null }); copy(promptFor(title.value.trim(), det.value.trim())); title.value = ''; det.value = ''; draw(); } catch (e) { alert(e.message); } } }, 'Save idea + copy request');
    const box = h('div', { class: 'box', id: 'v12-ideas' }, h('h3', {}, '💡 Ideas & feature requests'),
      h('small', { style: 'display:block;color:var(--dim);margin-bottom:8px' }, 'Save an idea, then paste the copied request into a new chat to get the code.'), title, h('br'), det, h('div', { class: 'row', style: 'margin-top:8px' }, save), list);
    draw();
    return box;
  }

  /* ---------- 4. calm mode (OFF until approved): muted, Disney-soft thumbnails ---------- */
  function applyCalm() {
    const ex = document.getElementById('v12-calm');
    if (!on('calm')) { if (ex) ex.remove(); return; }
    if (ex) return;
    const st = document.createElement('style'); st.id = 'v12-calm';
    st.textContent = '.card .th,.card img,#app img{filter:saturate(.45) brightness(.88) contrast(.92) sepia(.1)!important}' +
      '.card,.card .th,button{box-shadow:none!important;text-shadow:none!important}' +
      '.card .th::before{background:none!important}*{animation-iteration-count:1!important}';
    document.head.append(st);
  }
  applyCalm();

  /* ---------- 5. one login box (OFF until approved): type the PIN or the parent password right in it ---------- */
  function enhanceLogin() {
    const pill = document.querySelector('#app .pin .pill'); if (!pill || document.getElementById('v12-code')) return;
    const old = [...document.querySelectorAll('#app .pin button')].find((b) => /parent sign-in/i.test(b.textContent));
    if (old) (old.parentElement.tagName === 'P' ? old.parentElement : old).style.display = 'none';
    let parent = false, pt = null;
    const submitParent = () => { const v = inp.value; if (!v) return; masterScreen(); const pw = document.querySelector('#app input[type=password]'), go = document.querySelector('#app button.go'); if (pw && go) { pw.value = v; go.click(); } };
    const inp = h('input', { id: 'v12-code', type: 'password', inputmode: 'numeric', autocomplete: 'off', placeholder: 'Enter your 4-digit PIN', 'aria-label': 'PIN', style: 'text-align:center;max-width:300px;margin:0 auto' });
    const setMode = (p) => { parent = p; inp.value = ''; inp.type = 'password'; inp.setAttribute('inputmode', p ? 'text' : 'numeric'); inp.placeholder = p ? 'Parent password' : 'Enter your 4-digit PIN'; inp.style.borderColor = p ? 'var(--gold)' : ''; inp.focus(); };
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && parent && inp.value) { clearTimeout(pt); submitParent(); }
    });
    inp.addEventListener('input', () => {
      if (parent) { clearTimeout(pt); if (inp.value.length >= 4) pt = setTimeout(submitParent, 1200); return; }
      inp.value = inp.value.replace(/\D/g, '').slice(0, 4);
      if (inp.value.length === 4) { inp.value.split('').forEach((d) => { const k = document.querySelector('.keys button[aria-label="' + d + '"]'); if (k) k.click(); }); inp.value = ''; }
    });
    let last = 0;
    const tap = () => { const now = Date.now(); if (now - last < 450) { last = 0; setMode(!parent); } else last = now; };
    inp.addEventListener('touchend', tap); inp.addEventListener('mouseup', tap);
    pill.replaceWith(inp);
  }
  const _loginScreen = loginScreen;
  loginScreen = function () { _loginScreen.apply(this, arguments); if (on('login')) enhanceLogin(); };

  /* ---------- saved switches (uses your existing get_flags / admin_set_flag) ---------- */
  sb.rpc('get_flags').then((r) => {
    if (!r || !r.data) return;
    ['calm', 'login', 'kididea', 'ytstrict', 'failsafe'].forEach((k) => { if (typeof r.data[k] === 'boolean') flags[k] = r.data[k]; });
    applyCalm(); if (on('login')) enhanceLogin(); try { applyKidIdea(); } catch (e) {}
  });
  function lookBox() {
    const mk = (k, label) => {
      const b = h('button', {});
      const paint = () => { b.textContent = label + ': ' + (flags[k] ? 'ON' : 'OFF'); b.className = 'mini' + (flags[k] ? ' go' : ''); };
      paint();
      b.addEventListener('click', async () => {
        try { await call('admin_set_flag', { flag: k, val: !flags[k] }); flags[k] = !flags[k]; paint(); applyCalm(); applyKidIdea(); toast(label + (flags[k] ? ' is on.' : ' is off.') + (k === 'login' ? ' Shows next time the login screen opens.' : '')); }
        catch (e) { alert(e.message); }
      });
      return b;
    };
    return h('div', { class: 'box', id: 'v12-look' }, h('h3', {}, '🌙 Look settings'),
      h('small', { style: 'display:block;color:var(--dim);margin-bottom:8px' }, 'Calm mode mutes thumbnails. One login box lets you type the PIN or parent password right in the login box.'),
      h('div', { class: 'row' }, mk('calm', 'Calm mode'), mk('login', 'One login box'), mk('kididea', 'Kid idea button'), mk('ytstrict', 'Strict YouTube lock'), mk('failsafe', 'Auto-retry & backup')));
  }

  /* ---------- 6. organized parent dashboard: tabs ---------- */
  const TABS = [['all', '📋 Everything'], ['kids', '👨‍👩‍👧 Kids'], ['requests', '📥 Requests'], ['videos', '🎬 Videos'], ['screen', '🛡️ Screening'], ['devices', '📱 Devices'], ['features', '✨ Features'], ['settings', '⚙️ Settings']];
  const RULES = [
    [/build a feature|feature|idea/i, 'features'], [/ai screening|held/i, 'screen'], [/request/i, 'requests'],
    [/device|attention grabber/i, 'devices'],
    [/master password|look settings|system check/i, 'settings'],
    [/video|media|creator|youtuber|add anything|podcast|cleanup|shelves/i, 'videos'],
  ];
  const tabOf = (box) => { if (box.dataset && box.dataset.tab) return box.dataset.tab; const t = (box.querySelector('h3') || {}).textContent || box.id || ''; for (const [re, k] of RULES) if (re.test(t)) return k; return 'kids'; };
  const st = document.createElement('style'); st.textContent = '.v12-off{display:none!important}#v12-tabs button.go{font-weight:700}'; document.head.append(st);
  function organize() {
    const bar = document.querySelector('#app .bar h2');
    if (!bar || !/parent dashboard/i.test(bar.textContent)) return;
    const wrap = document.querySelector('#app .wrap'); if (!wrap) return;
    let cur = 'kids'; try { cur = sessionStorage.getItem('fs-v12-tab') || 'kids'; } catch (e) {}
    let row = document.getElementById('v12-tabs');
    if (!row) {
      row = h('div', { class: 'row', id: 'v12-tabs', style: 'position:sticky;top:0;z-index:20;background:var(--bg);padding:8px 0' });
      TABS.forEach(([k, label]) => row.append(h('button', { 'data-tab': k, onclick: () => { try { sessionStorage.setItem('fs-v12-tab', k); } catch (e) {} organize(); window.scrollTo(0, 0); } }, label)));
      const firstBox = wrap.querySelector('.box'); firstBox ? wrap.insertBefore(row, firstBox) : wrap.append(row);
    }
    [...row.children].forEach((b) => b.className = b.dataset.tab === cur ? 'go' : '');
    wrap.querySelectorAll(':scope > .box').forEach((box) => box.classList.toggle('v12-off', cur !== 'all' && tabOf(box) !== cur));
  }
  let orgTimer = null;
  new MutationObserver(() => { clearTimeout(orgTimer); orgTimer = setTimeout(() => { organize(); try { addCardMenus(); } catch (e) {} try { applyKidIdea(); } catch (e) {} }, 120); }).observe(document.getElementById('app'), { childList: true, subtree: true });

  /* ---------- 7. build features inside the app ---------- */
  const SAFE = /[?&]safe=1/.test(location.search);
  const runAddon = (a) => { const sc = scanCode(a.code); if (sc.level === 'high') return 'Blocked for safety: ' + sc.findings.filter((x) => x.level === 'high').map((x) => x.msg).join('; '); try { new Function(a.code)(); return ''; } catch (e) { console.error('Add-on failed:', a.title, e); return String(e && e.message || e); } };
  if (!SAFE) sb.rpc('get_addons').then((r) => { if (r && Array.isArray(r.data)) r.data.forEach(runAddon); });

  function featuresBox() {
    const ta = h('textarea', { rows: '3', placeholder: 'Describe the feature you want, in plain words', style: 'width:100%;background:var(--surf);border:2px solid var(--surf2);border-radius:12px;padding:12px;color:inherit;font:inherit' });
    const msg = h('small', { style: 'display:block;color:var(--dim);margin:8px 0' }, 'Takes about a minute. Nothing goes live until you turn it on. If something ever breaks, open the app with ?safe=1 on the end of the address to start without any added features.');
    const list = h('div', {});
    const errs = {};
    const callBuilder = async (payload) => {
      const r = await fetch(sb.supabaseUrl + '/functions/v1/feature-builder', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: sb.supabaseKey }, body: JSON.stringify(Object.assign({ pw: masterPw }, payload)) });
      const d = await r.json(); if (d.error) throw new Error(d.error); return d;
    };
    const draw = async () => {
      try {
        const rows = await call('admin_list_addons');
        list.replaceChildren(...(rows.length ? rows.map((a) => {
          const fi = h('input', { placeholder: 'What is wrong, or what should change?', value: errs[a.id] ? 'It shows this error: ' + errs[a.id] : '' });
          const fstat = h('small', { style: 'display:block;color:var(--dim);margin-top:4px' }, 'Makes a new fixed copy. Your original stays as it is.');
          const fgo = h('button', { class: 'mini go', onclick: async () => {
            if (!fi.value.trim()) return; fgo.disabled = true; fstat.textContent = 'Rebuilding… about a minute.';
            try { const d = await callBuilder({ request: fi.value.trim(), refine_id: a.id }); fstat.textContent = 'Done: ' + d.title + '. ' + d.notes; draw(); }
            catch (e) { fstat.textContent = 'Could not fix it: ' + e.message; }
            fgo.disabled = false;
          } }, 'Rebuild');
          const fix = h('div', { style: 'display:none;margin-top:8px' }, fi, h('div', { class: 'row', style: 'margin:6px 0 0' }, fgo), fstat);
          return h('div', { style: 'border-top:1px solid var(--surf2);padding:8px 0' },
            h('div', {}, (a.enabled ? '✅ ' : '📝 ') + a.title), a.notes ? h('small', { style: 'display:block;color:var(--dim)' }, a.notes) : '',
            (() => { const sc = scanCode(a.code); return h('small', { style: 'display:block;color:' + (sc.level === 'high' ? 'var(--red)' : 'var(--dim)') }, sc.level === 'ok' ? '🟢 Safety scan: looks safe' : (sc.level === 'high' ? '🔴 Risky: ' : '🟡 Check: ') + gtext(sc)); })(),
            h('div', { class: 'row', style: 'margin:6px 0 0' },
              h('button', { class: 'mini', onclick: () => { const er = runAddon(a); if (er) { errs[a.id] = er; fi.value = 'It shows this error: ' + er; fix.style.display = 'block'; toast('That feature hit an error. Use Fix / improve.'); } else { toast('Trying it now. Reload the app to undo.'); try { dashboard(); } catch (e) {} } } }, 'Try now'),
              h('button', { class: 'mini', onclick: () => { fix.style.display = fix.style.display === 'none' ? 'block' : 'none'; } }, 'Fix / improve'),
              h('button', { class: 'mini' + (a.enabled ? '' : ' go'), onclick: async () => { const sc0 = scanCode(a.code); if (!a.enabled && sc0.level === 'high') { alert('Not turned on. This feature looks risky: ' + gtext(sc0) + '.\nUse Fix / improve and ask for a safer version.'); return; } try { await call('admin_set_addon', { aid: a.id, en: !a.enabled }); draw(); } catch (e) { alert(e.message); } } }, a.enabled ? 'Turn off' : 'Turn on for everyone'),
              h('button', { class: 'mini bad', onclick: async () => { if (!confirm('Delete ' + a.title + '?')) return; try { await call('admin_delete_addon', { aid: a.id }); draw(); } catch (e) { alert(e.message); } } }, 'Delete')),
            fix);
        }) : [h('small', {}, 'No added features yet.')]));
      } catch (e) { list.textContent = 'Could not load features: ' + e.message; }
    };
    const btn = h('button', { class: 'go', onclick: async () => {
      const text = ta.value.trim(); if (!text) return;
      btn.disabled = true; msg.textContent = 'Building… about a minute. Keep this screen open.';
      try {
        const r = await fetch(sb.supabaseUrl + '/functions/v1/feature-builder', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: sb.supabaseKey }, body: JSON.stringify({ pw: masterPw, request: text }) });
        const d = await r.json(); if (d.error) throw new Error(d.error);
        msg.textContent = 'Built: ' + d.title + '. ' + d.notes + ' Tap Try now below to test it.'; ta.value = ''; draw();
      } catch (e) { msg.textContent = 'Could not build it: ' + e.message; }
      btn.disabled = false;
    } }, '✨ Build it');
    const box = h('div', { class: 'box', id: 'v12-features', 'data-tab': 'features' }, h('h3', {}, '✨ Build a feature'), ta, h('div', { class: 'row', style: 'margin-top:8px' }, btn), msg, list);
    draw();
    return box;
  }

  /* ---------- 8. parent menu on every video thumbnail ---------- */
  function findMedia(card) {
    const t = (card.querySelector('.tx div') || {}).textContent, c = (card.querySelector('.tx small') || {}).textContent;
    return (media || []).find((m) => m.title === t && m.creator === c);
  }
  function videoMenu(m) {
    const close = () => ov.remove();
    const act = (fn) => async () => { try { await fn(); await loadMedia(); close(); home(); } catch (e) { alert(e.message); } };
    const b = (label, fn, cls) => h('button', { class: cls || '', style: 'width:100%;max-width:320px', onclick: fn }, label);
    const ov = h('div', { class: 'overlay', style: 'z-index:99990' },
      h('h3', {}, m.title), h('small', { style: 'color:var(--dim)' }, m.creator + (m.held ? ' · ' + (m.held_reason || 'Held') : '')),
      b('🛡️ Hold as AI-generated', act(() => call('admin_hold_media', { mid: m.id, why: 'Looks AI-generated' }))),
      b('🙈 Hide from kids', act(() => call('admin_hold_media', { mid: m.id, why: 'Held by parent' }))),
      m.held ? b('↩ Show to kids again', act(() => call('admin_set_held', { mid: m.id, hold: false }))) : '',
      b('🖼️ Change thumbnail', () => { close(); thumbStudio(m); }),
      b('🗑️ Delete video', act(async () => { if (!confirm('Delete ' + m.title + '?')) throw new Error('Cancelled'); await call('admin_delete_media', { mid: m.id }); }), 'bad'),
      b('Close', close));
    document.body.append(ov);
  }
  function addCardMenus() {
    if (!me || !me.is_parent) return;
    document.querySelectorAll('#app .card').forEach((card) => {
      if (card.querySelector('.v12-menu')) return;
      const th = card.querySelector('.th'), m = th && findMedia(card); if (!m) return;
      th.style.position = 'relative';
      const dot = h('span', { class: 'v12-menu', role: 'button', 'aria-label': 'Video options', style: 'position:absolute;top:6px;right:6px;background:rgba(0,0,0,.65);color:#fff;border-radius:99px;padding:4px 10px;font-size:14px' }, '🛡️ ⋯');
      dot.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); videoMenu(m); });
      th.append(dot);
    });
  }

  /* ---------- 9. check all features ---------- */
  function checkBox() {
    const out = h('div', {});
    const NIL = '00000000-0000-0000-0000-000000000000';
    const btn = h('button', { class: 'go', onclick: () => run() }, '🩺 Check all features');
    let report = '';
    async function run() {
      btn.disabled = true; out.replaceChildren(h('small', {}, 'Checking…'));
      const rows = [];
      const t = async (name, fn, hint) => {
        try { const d = await fn(); if (d && d.warn) rows.push(['⚠️', name, d.warn]); else rows.push(['✅', name, d || '']); }
        catch (e) { rows.push(['❌', name, (hint ? hint + ' ' : '') + '(' + (e.message || e) + ')']); }
      };
      const rpc = async (fn, a) => { const r = await sb.rpc(fn, a || {}); if (r.error) throw r.error; return r.data; };
      let flags = {};
      await t('Video library', async () => { if (!media || !media.length) throw new Error('no videos loaded'); return media.length + ' videos, ' + media.filter((m) => m.held).length + ' held back from kids'; });
      await t('Parent password and admin tools', async () => { const d = await rpc('admin_list_ideas', { pw: masterPw }); return 'working, ' + d.length + ' saved ideas'; });
      await t('Look switches', async () => { flags = (await rpc('get_flags')) || {}; return 'Calm mode ' + (flags.calm ? 'ON' : 'OFF') + ', one login box ' + (flags.login ? 'ON' : 'OFF'); });
      await t('Added features loader', async () => { const d = await rpc('get_addons'); return d.length + ' turned on for everyone'; });
      await t('Feature list', async () => { const d = await rpc('admin_list_addons', { pw: masterPw }); return d.length + ' saved, ' + d.filter((a) => a.enabled).length + ' on'; });
      await t('Hold / thumbnail / idea tools', async () => { await rpc('admin_hold_media', { pw: masterPw, mid: NIL, why: 'check' }); await rpc('admin_set_held', { pw: masterPw, mid: NIL, hold: false }); await rpc('admin_set_thumbnail', { pw: masterPw, mid: NIL, url: '' }); await rpc('admin_set_idea_status', { pw: masterPw, fid: NIL, st: 'idea' }); return 'all four respond'; }, 'Ask for help with these.');
      await t('Security guard', async () => (window.__fsGuard ? 'active, ' + (window.__fsBlocked || []).length + ' blocked' : { warn: 'not running' }));
      await t('App version on this device', async () => (window.__fsVersion === '2026-12-27-b' ? 'newest (' + window.__fsVersion + ')' : { warn: 'old copy. Upload the newest v11-addons.js and reopen the app.' }));
      await t('Kid idea button', async () => { const r = await sb.rpc('submit_idea', { input_pin: 'none', t: 'check', d: null }); if (r.error) throw r.error; return (flags.kididea ? 'switched ON' : 'switched OFF in Look settings') + ', sending works'; });
      await t('Import retry list', async () => { const q = await rpc('admin_list_import_queue', { pw: masterPw }); return (flags.failsafe ? 'auto-retry ON' : { warn: 'auto-retry is OFF in Look settings' }) + (q.length ? ', ' + q.length + ' waiting' : ', nothing waiting'); });
      await t('Kid YouTube lock', async () => (String(playYouTube).indexOf('shieldPlayer') > -1 ? 'active for kids' : { warn: 'not active' }));
      await t('Calm mode on screen', async () => (flags.calm ? (document.getElementById('v12-calm') ? 'applied' : { warn: 'on, but not applied until you reload' }) : 'off'));
      await t('AI screening in the background', async () => (flags.last_attention_check ? 'last ran ' + new Date(flags.last_attention_check).toLocaleString() : { warn: 'no report yet. It runs every 2 hours.' }));
      await t('Feature builder', async () => {
        const r = await fetch(sb.supabaseUrl + '/functions/v1/feature-builder', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: sb.supabaseKey }, body: JSON.stringify({ pw: masterPw, check: true }) });
        const d = await r.json(); if (d.error) throw new Error(d.error);
        if (!d.hasKey) return { warn: 'no AI key saved yet. Add AI_API_KEY in Supabase secrets.' };
        flags.__ntfy = d.ntfyTopicSet; return 'ready, using ' + d.provider;
      });
      await t('Phone notifications (Ntfy)', async () => (flags.__ntfy === undefined ? { warn: 'could not check' } : flags.__ntfy ? 'topic is set' : { warn: 'no Ntfy topic saved' }));
      const ok = rows.filter((r) => r[0] === '✅').length, w = rows.filter((r) => r[0] === '⚠️').length, bad = rows.filter((r) => r[0] === '❌').length;
      report = rows.map((r) => r[0] + ' ' + r[1] + ': ' + r[2]).join('\n');
      out.replaceChildren(
        h('div', { style: 'margin:8px 0;font-weight:700' }, ok + ' working, ' + w + ' to look at, ' + bad + ' broken'),
        h('table', {}, ...rows.map((r) => h('tr', {}, h('td', {}, r[0]), h('td', {}, r[1]), h('td', { style: 'color:var(--dim)' }, String(r[2]))))),
        h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'mini', onclick: () => copy('Family Stream check results:\n' + report) }, 'Copy results')));
      btn.disabled = false;
    }
    return h('div', { class: 'box', id: 'v12-check', 'data-tab': 'settings' }, h('h3', {}, '🩺 Check all features'),
      h('small', { style: 'display:block;color:var(--dim);margin-bottom:8px' }, 'Tests every feature and tells you what is working. Safe: it does not change anything.'), btn, out);
  }

  /* ---------- 10. thumbnail studio: video frames or real calming landscape photos ---------- */
  function thumbStudio(m) {
    const yid = (typeof ytId === 'function') ? ytId(m.video_url) : null;
    const close = () => ov.remove();
    const apply = async (url) => { try { await call('admin_set_thumbnail', { mid: m.id, url }); await loadMedia(); close(); home(); toast('Thumbnail changed.'); } catch (e) { alert(e.message); } };
    const gridCss = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;width:100%;max-width:700px';
    const tile = (label, url, shown) => h('button', { class: 'card', style: 'padding:6px', onclick: () => apply(url) },
      h('img', { src: shown || url, alt: label, style: 'width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px;background:var(--surf2)' }), h('small', { style: 'color:var(--dim)' }, label));
    const grid = h('div', { style: gridCss });
    grid.append(tile('Original (reset)', '', yid ? 'https://i.ytimg.com/vi/' + yid + '/hqdefault.jpg' : ''));
    if (yid) [['Frame 1', 'hq1'], ['Frame 2', 'hq2'], ['Frame 3', 'hq3'], ['Widescreen', 'maxresdefault']].forEach(([l, f]) => grid.append(tile(l, 'https://i.ytimg.com/vi/' + yid + '/' + f + '.jpg')));

    const photos = h('div', { style: gridCss });
    const q = h('input', { value: 'calm lake landscape', placeholder: 'What kind of calm photo? (lake, forest, mountains…)' });
    const search = async () => {
      photos.replaceChildren(h('small', { style: 'color:var(--dim)' }, 'Searching…'));
      try {
        const url = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=40&gsrsearch=' + encodeURIComponent(q.value.trim() + ' filetype:bitmap') +
          '&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=640&format=json&formatversion=2&origin=*';
        const r = await fetch(url); const d = await r.json();
        const pages = (d.query && d.query.pages) || [];
        const good = pages.map((p) => ({ title: p.title || '', i: (p.imageinfo || [])[0] })).filter((x) => x.i && x.i.mime === 'image/jpeg' && x.i.width >= 1000 && x.i.width > x.i.height * 1.3 && x.i.thumburl && x.i.thumburl.length < 900 && !/map|diagram|flag|logo|coat|chart|poster|painting|drawing|stamp|postcard/i.test(x.title)).slice(0, 12);
        photos.replaceChildren(...(good.length ? good.map((x, n) => tile(((x.i.extmetadata && x.i.extmetadata.LicenseShortName && x.i.extmetadata.LicenseShortName.value) || 'Photo') + ' · ' + (n + 1), x.i.thumburl)) : [h('small', { style: 'color:var(--dim)' }, 'No good photos found. Try different words.')]));
      } catch (e) { photos.replaceChildren(h('small', { style: 'color:var(--dim)' }, 'Could not search right now: ' + e.message)); }
    };
    q.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') search(); });
    const chips = h('div', { class: 'row' }, ...['Calm lake', 'Misty forest', 'Mountains', 'Ocean waves', 'Green meadow', 'Sunset sky', 'Snowy woods', 'Desert dunes'].map((c) =>
      h('button', { class: 'mini', onclick: () => { q.value = c.toLowerCase() + ' landscape'; search(); } }, c)));
    const ov = h('div', { class: 'overlay', style: 'z-index:99991;justify-content:flex-start;overflow:auto' },
      h('h3', {}, 'Thumbnail for ' + m.title), h('small', { style: 'color:var(--dim)' }, 'Tap a picture to use it.'), grid,
      h('div', { style: 'width:100%;max-width:700px' }, h('h3', {}, '🌄 Real calming photos'),
        h('small', { style: 'display:block;color:var(--dim);margin-bottom:6px' }, 'Real landscape photos from Wikimedia Commons (free to use).'), chips, q, h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'go', onclick: search }, 'Search photos'))),
      photos,
      h('div', { class: 'row' }, h('button', { onclick: () => { const u = prompt('Paste an image link'); if (u) apply(u.trim()); } }, 'Paste an image link'), h('button', { onclick: close }, 'Close')));
    document.body.append(ov);
    search();
  }

  /* ---------- security scan box ---------- */
  function secBox() {
    const out = h('div', {});
    const btn = h('button', { class: 'go', onclick: () => run() }, '🛡️ Run security scan');
    async function run() {
      btn.disabled = true; out.replaceChildren(h('small', {}, 'Scanning…'));
      const rows = [], extra = [];
      const blocked = (window.__fsBlocked || []).length;
      rows.push(window.__fsGuard ? ['✅', 'Network guard', 'active. ' + blocked + ' blocked attempt' + (blocked === 1 ? '' : 's') + ' since you opened the app'] : ['❌', 'Network guard', 'not running']);
      try {
        const list = await call('admin_list_addons', { pw: masterPw });
        const res = list.map((a) => [a, scanCode(a.code)]);
        const high = res.filter((x) => x[1].level === 'high'), med = res.filter((x) => x[1].level === 'medium');
        rows.push([high.length ? '❌' : med.length ? '⚠️' : '✅', 'Added features', list.length + ' scanned: ' + (list.length - high.length - med.length) + ' safe, ' + med.length + ' to check, ' + high.length + ' risky' + (high.length ? ' (' + high.map((x) => x[0].title).join(', ') + ')' : '')]);
        const onRisky = high.filter((x) => x[0].enabled);
        if (onRisky.length) extra.push(h('button', { class: 'bad', onclick: async () => { for (const x of onRisky) await call('admin_set_addon', { aid: x[0].id, en: false }); run(); } }, 'Turn off ' + onRisky.length + ' risky feature' + (onRisky.length === 1 ? '' : 's')));
      } catch (e) { rows.push(['❌', 'Added features', 'could not scan (' + e.message + ')']); }
      const flagged = [];
      let insecure = 0;
      (media || []).forEach((m) => ['video_url', 'audio_url', 'thumbnail_url'].forEach((k) => { const p = linkProblem(m[k]); if (!p) return; if (p[0] === 'low') insecure++; else flagged.push([m, k, p[1]]); }));
      rows.push([flagged.length ? '❌' : '✅', 'Video and picture links', (media || []).length + ' videos checked: ' + flagged.length + ' risky link' + (flagged.length === 1 ? '' : 's') + (insecure ? ', plus ' + insecure + ' using plain http (low risk)' : '')]);
      out.replaceChildren(
        h('table', {}, ...rows.map((r) => h('tr', {}, h('td', {}, r[0]), h('td', {}, r[1]), h('td', { style: 'color:var(--dim)' }, r[2])))),
        extra.length ? h('div', { class: 'row', style: 'margin-top:8px' }, ...extra) : '',
        flagged.length ? h('table', { style: 'margin-top:8px' }, ...flagged.slice(0, 20).map((x) => h('tr', {}, h('td', {}, h('div', {}, x[0].title), h('small', { style: 'color:var(--dim)' }, x[2])),
          h('td', {}, h('button', { class: 'mini bad', onclick: async () => { try { await call('admin_hold_media', { mid: x[0].id, why: 'Suspicious link' }); await loadMedia(); run(); } catch (e) { alert(e.message); } } }, 'Hold'))))) : '');
      btn.disabled = false;
    }
    return h('div', { class: 'box', id: 'v12-sec', 'data-tab': 'screen' }, h('h3', {}, '🔒 Security scan'),
      h('small', { style: 'display:block;color:var(--dim);margin-bottom:8px' }, 'Checks added features and video links for anything risky. Risky features are blocked from running automatically.'), btn, out);
  }

  /* ---------- kid idea button (OFF until you turn it on in Look settings) ---------- */
  function applyKidIdea() {
    const ex = document.getElementById('v12-kidbtn');
    const show = flags.kididea && me && !me.is_parent && sessionPin;
    if (!show) { if (ex) ex.remove(); return; }
    if (ex) return;
    const btn = h('button', { id: 'v12-kidbtn', 'aria-label': 'Suggest an idea', style: 'position:fixed;right:14px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:40;border-radius:99px;padding:10px 14px;opacity:.85', onclick: () => {
      const t = h('input', { placeholder: 'My idea for the app…', maxlength: '120' }), d = h('input', { placeholder: 'Tell us more (optional)', maxlength: '300' });
      const ov = h('div', { class: 'overlay', style: 'z-index:99992' }, h('h3', {}, 'Got an idea for the app?'), t, d,
        h('div', { class: 'row' }, h('button', { class: 'go', onclick: async () => {
          if (!t.value.trim()) return;
          const r = await sb.rpc('submit_idea', { input_pin: sessionPin, t: t.value.trim(), d: d.value.trim() || null });
          ov.remove(); toast(r.data ? 'Thanks! A parent will take a look.' : 'Could not send it. You can send up to 5 a day.');
        } }, 'Send'), h('button', { onclick: () => ov.remove() }, 'Cancel')));
      document.body.append(ov);
    } }, '💡');
    document.body.append(btn);
  }
  setInterval(() => { try { applyKidIdea(); } catch (e) {} }, 1500);
  window.__fsVersion = '2026-12-27-b';

  /* ---------- 11. alerts, screen-off and time-up messages break out of fullscreen ---------- */
  function removePlayer() {
    try { if (window.__yt && window.__yt.destroy) window.__yt.destroy(); } catch (e) {}
    window.__yt = null;
    document.querySelectorAll('#app iframe[src*="youtube"]').forEach((f) => f.remove());
  }
  function breakFullscreen() {
    if (!window.__fsPaused || Date.now() - window.__fsPaused.at > 20000) {
      let ytOn = false; try { ytOn = !!(window.__yt && window.__yt.getPlayerState && window.__yt.getPlayerState() === 1); } catch (e) {}
      window.__fsPaused = { yt: ytOn, vids: [...document.querySelectorAll('video,audio')].filter((m) => !m.paused), at: Date.now() };
    }
    let t = 0; try { t = window.__yt && window.__yt.getCurrentTime ? window.__yt.getCurrentTime() : 0; } catch (e) {}
    try { if (window.__yt && window.__yt.pauseVideo) window.__yt.pauseVideo(); } catch (e) {}
    document.querySelectorAll('video,audio').forEach((m) => { try { m.pause(); if (m.webkitExitFullscreen) m.webkitExitFullscreen(); } catch (e) {} });
    try { if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) {}
    const iphone = /iPhone|iPod/.test(navigator.userAgent);
    setTimeout(() => {
      if (document.fullscreenElement || document.webkitFullscreenElement || iphone) {
        if (window.__yt && window.__fsNow) { window.__fsResume = { t, at: Date.now() }; removePlayer(); }
      }
    }, 350);
  }
  function resumeVideo() {
    if (document.querySelector('.overlay.alert, #v7-lock')) return;       // still blocked, wait
    const pz = window.__fsPaused; window.__fsPaused = null;
    const r = window.__fsResume;
    if (!r && pz && Date.now() - pz.at < 15 * 60 * 1000) {                // video was only paused: press play again
      try { if (pz.yt && window.__yt && window.__yt.playVideo) window.__yt.playVideo(); } catch (e) {}
      pz.vids.forEach((m) => { try { m.play(); } catch (e) {} });
      return;
    }
    if (!r) return;
    window.__fsResume = null;
    if (Date.now() - r.at > 15 * 60 * 1000 || !window.__fsNow) return;      // too old
    if (!document.querySelector('#app .ytframe, #app .wrap div[style*="aspect-ratio"]')) return;  // kid already left the player
    window.__fsStart = r.t;
    try { playYouTube(window.__fsNow.m, window.__fsNow.yid); } catch (e) { console.error(e); }
  }
  const urgentOverlay = (n) => n.nodeType === 1 && n.classList && n.classList.contains('overlay') && !/^999/.test(String(n.style && n.style.zIndex || ''));
  if (document.body) new MutationObserver((muts) => { for (const m of muts) { for (const n of m.addedNodes) if (urgentOverlay(n)) { if (n.classList.contains('alert')) startAlertTimer(n); breakFullscreen(); return; } for (const n of m.removedNodes) if (urgentOverlay(n)) { setTimeout(resumeVideo, 400); } } }).observe(document.body, { childList: true, subtree: true });
  // a lock or alert that is already showing must also win if the video was put back into fullscreen
  setInterval(() => { if ((document.fullscreenElement || document.webkitFullscreenElement) && document.querySelector('.overlay.alert, #v7-lock')) breakFullscreen(); }, 2000);

  /* ---------- 12. attention grabber with a duration ---------- */
  const _rpcOrig = sb.rpc.bind(sb);
  sb.rpc = function (fn, args) {
    if (fn === 'admin_send_alert' && args) {
      let secs = 0; try { secs = parseInt(localStorage.getItem('fs-alert-secs') || '0', 10) || 0; } catch (e) {}
      if (secs > 0) return _rpcOrig('admin_send_alert2', Object.assign({}, args, { secs }));
    }
    return _rpcOrig(fn, args);
  };
  function addDurationPicker() {
    const box = [...document.querySelectorAll('#app .wrap .box')].find((b) => ((b.querySelector('h3') || {}).textContent || '').startsWith('Attention grabber'));
    if (!box || box.querySelector('#v12-dur')) return;
    const sel = h('select', { id: 'v12-dur', style: 'width:auto' }, ...[[0, 'Until they tap \u201cGot it\u201d'], [10, '10 seconds'], [20, '20 seconds'], [30, '30 seconds'], [60, '1 minute'], [120, '2 minutes'], [300, '5 minutes']].map(([v, l]) => h('option', { value: String(v) }, l)));
    try { sel.value = localStorage.getItem('fs-alert-secs') || '0'; } catch (e) {}
    sel.addEventListener('change', () => { try { localStorage.setItem('fs-alert-secs', sel.value); } catch (e) {} });
    box.append(h('div', { class: 'row', style: 'margin-top:8px;align-items:center' }, 'Show for', sel),
      h('small', { style: 'display:block;color:var(--dim)' }, 'When the time is up, the kid goes right back to their video at the same spot.'));
  }
  async function startAlertTimer(ov) {
    if (!me || me.is_parent) return;
    const text = (ov.querySelector('h1') || {}).textContent; if (!text) return;
    let row = null;
    try { const r = await sb.from('attention_alerts').select('duration_seconds,created_at').eq('message', text).order('created_at', { ascending: false }).limit(1); row = r.data && r.data[0]; } catch (e) {}
    if (!row || !row.duration_seconds || Date.now() - new Date(row.created_at).getTime() > 10 * 60000 || !document.body.contains(ov)) return;
    ov.querySelectorAll('button').forEach((b) => { b.style.display = 'none'; });
    let left = row.duration_seconds;
    const cd = h('div', { style: 'font-size:20px;opacity:.8' }, 'Back to your video in ' + left + 's');
    ov.append(cd);
    const iv = setInterval(() => {
      if (!document.body.contains(ov)) { clearInterval(iv); return; }
      left--;
      if (left <= 0) { clearInterval(iv); try { speechSynthesis.cancel(); } catch (e) {} ov.remove(); } else cd.textContent = 'Back to your video in ' + left + 's';
    }, 1000);
  }

  /* ---------- 13. browse a creator's older videos, 15 at a time, and pick which to add ---------- */
  function browseBox() {
    const creatorSel = h('select', { style: 'width:100%' }, h('option', { value: '' }, 'Loading creators…'));
    const pasteIn = h('input', { placeholder: 'Or paste a channel link / @name (not in your list yet)', style: 'margin-top:8px' });
    const pasteName = h('input', { placeholder: 'Name to show for that creator', style: 'margin-top:8px' });
    const status = h('small', { style: 'display:block;color:var(--dim);margin:8px 0' }, 'Pick a creator, then tap \u201cShow 15\u201d. You choose which ones to add.');
    const list = h('div', {}), actions = h('div', { class: 'row', style: 'margin-top:8px' });
    let creators = [], cur = null, usedCursor = '', nextCursor = '', page = [], ticks = {};
    const store = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };
    const fetchStore = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
    const sk = () => 'fs-browse-' + (cur && cur.cid || cur && cur.url || '');
    call('admin_list_creators').then((d) => { creators = d || []; creatorSel.replaceChildren(h('option', { value: '' }, 'Choose a creator\u2026'), ...creators.map((c, i) => h('option', { value: String(i) }, c.name))); }).catch((e) => { creatorSel.replaceChildren(h('option', { value: '' }, 'Could not load creators: ' + e.message)); });
    const inLibrary = (id) => (media || []).some((m) => (m.video_url || '').indexOf(id) > -1);
    function pick() {
      const c = creators[+creatorSel.value];
      cur = c ? { name: c.name, cid: c.channel_id, url: c.channel_url || c.channel_id } : null;
      list.replaceChildren(); actions.replaceChildren(); page = []; ticks = {};
      if (!cur) return;
      usedCursor = fetchStore(sk()); nextCursor = usedCursor;
      status.textContent = usedCursor ? 'Continuing where you left off. Tap \u201cShow 15\u201d.' : 'Starting from the newest. Tap \u201cShow 15\u201d.';
      actions.append(h('button', { class: 'go', onclick: () => load() }, 'Show 15'), usedCursor ? h('button', { class: 'mini', onclick: () => { store(sk(), null); pick(); } }, 'Start over') : '');
    }
    creatorSel.addEventListener('change', pick);
    async function load() {
      let target = cur;
      if (!target) { const u = pasteIn.value.trim(), n = pasteName.value.trim(); if (!u || !n) { status.textContent = 'Choose a creator, or paste a link and a name.'; return; } target = cur = { name: n, cid: '', url: u }; }
      status.textContent = 'Loading\u2026'; actions.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try {
        let d, tries = 0;
        for (;;) {
          const r = await fetch(sb.supabaseUrl + '/functions/v1/import-creator', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: sb.supabaseKey }, body: JSON.stringify({ pw: masterPw, channel: target.url, name: target.name, browse: true, cursor: nextCursor }) });
          d = await r.json().catch(() => ({ error: 'YouTube is busy right now.', retryable: true }));
          if (!d.error || !(d.retryable || r.status >= 500) || !flags.failsafe || tries >= 3) break;
          tries++; status.textContent = 'YouTube is busy. Trying again (' + tries + ' of 3)\u2026';
          await new Promise((res) => setTimeout(res, (window.__fsDelays || [3000, 8000, 15000])[tries - 1]));
        }
        if (d.error) throw new Error(d.error);
        if (!cur.cid) cur.cid = d.cid;
        usedCursor = nextCursor; nextCursor = d.cursor || ''; store(sk(), usedCursor || null);
        page = d.items || []; ticks = {}; render(!d.cursor);
      } catch (e) { status.textContent = 'Could not load: ' + e.message; actions.querySelectorAll('button').forEach((b) => { b.disabled = false; }); }
    }
    function render(atEnd) {
      list.replaceChildren(...page.map((v) => {
        const have = inLibrary(v.id);
        const cb = h('input', { type: 'checkbox', style: 'width:auto;flex:none' }); cb.disabled = have;
        cb.addEventListener('change', () => { ticks[v.id] = cb.checked; refreshBtn(); });
        return h('label', { style: 'display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--surf2)' }, cb,
          h('img', { src: 'https://i.ytimg.com/vi/' + v.id + '/mqdefault.jpg', alt: '', style: 'width:110px;aspect-ratio:16/9;object-fit:cover;border-radius:8px;flex:none;background:var(--surf2)' }),
          h('div', {}, h('div', {}, v.title || 'Untitled'), h('small', { style: 'color:var(--dim)' }, have ? '\u2713 already in your library' : (v.published ? 'about ' + v.published : ''))));
      }));
      status.textContent = page.length ? 'Tick the ones you want. Nothing is added until you tap Add.' : 'No more videos found.';
      if (atEnd && page.length) status.textContent += ' This is the last page YouTube listed.';
      actions.replaceChildren(
        h('button', { class: 'mini', onclick: () => { page.forEach((v) => { if (!inLibrary(v.id)) ticks[v.id] = true; }); list.querySelectorAll('input[type=checkbox]:not(:disabled)').forEach((c) => { c.checked = true; }); refreshBtn(); } }, 'Select all'),
        h('button', { class: 'mini', onclick: () => { ticks = {}; list.querySelectorAll('input[type=checkbox]').forEach((c) => { c.checked = false; }); refreshBtn(); } }, 'Select none'),
        h('button', { class: 'go', id: 'v12-addsel', onclick: addSelected }, ''),
        nextCursor ? h('button', { onclick: () => load() }, 'Skip these, show next 15') : '');
      refreshBtn();
    }
    function refreshBtn() { const b = document.getElementById('v12-addsel'); if (!b) return; const n = Object.values(ticks).filter(Boolean).length; b.textContent = '\u2705 Add ' + n + (nextCursor ? ' and show next 15' : ''); }
    async function addSelected() {
      const items = page.filter((v) => ticks[v.id]).map((v) => ({ id: v.id, title: v.title, published: v.published || '' }));
      try {
        if (items.length) { const r = await call('admin_import_videos', { cname: cur.name, cid: cur.cid, curl: String(cur.url).slice(0, 300), items }); toast('Added ' + (r && r.added != null ? r.added : items.length) + ' video' + (items.length === 1 ? '' : 's') + '.'); await loadMedia(); }
        if (nextCursor) load(); else { status.textContent = items.length ? 'Added. That was the last page.' : 'Nothing selected.'; render(true); }
      } catch (e) { alert(e.message); }
    }
    return h('div', { class: 'box', id: 'v12-browse', 'data-tab': 'videos' }, h('h3', {}, '\ud83d\udd0e Browse older videos'),
      h('small', { style: 'display:block;color:var(--dim);margin-bottom:8px' }, 'See a creator\u2019s videos 15 at a time, newest first, and add only the ones you want. It remembers where you stopped.'),
      creatorSel, pasteIn, pasteName, status, actions, list);
  }

  /* ---------- 14. fault switch: auto-retry, backup routes and a retry list for imports ---------- */
  const RETRYABLE = /503|502|504|429|busy|timeout|timed out|Could not reach|try again|failed to fetch|network|Could not find that channel|work out that channel|YouTube answered/i;
  const _importCreatorRaw = importCreator;
  importCreator = async function (name, channel) {
    if (!flags.failsafe) return _importCreatorRaw.apply(this, arguments);
    const delays = window.__fsDelays || [3000, 8000, 15000, 30000];
    let lastErr;
    for (let i = 0; i <= delays.length; i++) {
      try { return await _importCreatorRaw.call(this, name, channel); }
      catch (e) {
        lastErr = e;
        if (!RETRYABLE.test(String((e && e.message) || e)) || i === delays.length) break;
        try { if (typeof ytStatus === 'function') ytStatus('YouTube is busy. Trying again (' + (i + 1) + ' of ' + delays.length + ')\u2026'); } catch (er) {}
        await new Promise((res) => setTimeout(res, delays[i]));
      }
    }
    if (RETRYABLE.test(String((lastErr && lastErr.message) || lastErr))) {
      try { await call('queue_import', { ch: channel, nm: name }); } catch (e) {}
      const err = new Error('YouTube is busy right now, so I saved this on your retry list. It keeps trying on its own and will add the videos when it works.');
      err.queued = true; throw err;
    }
    throw lastErr;
  };
  function queueBox() {
    const list = h('div', {});
    const head = h('small', { style: 'display:block;color:var(--dim);margin-bottom:8px' }, 'Imports that YouTube turned away wait here and retry on their own every 20 minutes.');
    const draw = async () => {
      try {
        const rows = await call('admin_list_import_queue');
        list.replaceChildren(...(rows.length ? rows.map((q) => h('div', { style: 'border-top:1px solid var(--surf2);padding:8px 0' },
          h('div', {}, (q.name || q.channel)), h('small', { style: 'display:block;color:var(--dim)' }, (q.status === 'gave_up' ? 'Gave up after 12 tries. ' : 'Tried ' + q.tries + ' time' + (q.tries === 1 ? '' : 's') + '. ') + (q.last_error || 'Waiting for its turn.')))) : [h('small', {}, 'Nothing waiting. All good.')]));
        rows._n = rows.length; box.querySelector('h3').textContent = '\u23f3 Waiting to retry' + (rows.length ? ' (' + rows.length + ')' : '');
      } catch (e) { list.textContent = 'Could not load the list: ' + e.message; }
    };
    const clear = h('button', { class: 'mini bad', onclick: async () => { if (!confirm('Clear the whole retry list?')) return; try { await call('admin_clear_import_queue'); draw(); } catch (e) { alert(e.message); } } }, 'Clear list');
    const box = h('div', { class: 'box', id: 'v12-queue', 'data-tab': 'videos' }, h('h3', {}, '\u23f3 Waiting to retry'), head, list, h('div', { class: 'row', style: 'margin-top:8px' }, clear));
    draw();
    return box;
  }
})();
