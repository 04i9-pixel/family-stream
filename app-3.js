// ===== COMPAT (added at the very top; nothing below was changed) =====
// Lets older TV browsers (some Samsung / LG models) run the app: adds features they may be missing.
(function () {
  try {
    if (!Element.prototype.replaceChildren) {
      Element.prototype.replaceChildren = function () {
        while (this.firstChild) this.removeChild(this.firstChild);
        for (var i = 0; i < arguments.length; i++) { var n = arguments[i]; this.appendChild(typeof n === 'string' ? document.createTextNode(n) : n); }
      };
    }
    if (!Array.prototype.flat) {
      Array.prototype.flat = function (d) {
        d = d === undefined ? 1 : d;
        return d < 1 ? this.slice() : this.reduce(function (a, v) { return a.concat(Array.isArray(v) ? v.flat(d - 1) : v); }, []);
      };
    }
    if (window.HTMLMediaElement) {
      var _play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        var r = _play.apply(this, arguments);
        return r && typeof r.catch === 'function' ? r : Promise.resolve(r);
      };
    }
  } catch (e) {}
})();

// ===== CONFIG =====
const SUPABASE_URL = 'https://lhsqnnieilouudduhfun.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_Hwu5WtLxVGrYakxvGYL4Aw_eupSe1Z1';
// =======================================

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $app = document.getElementById('app');
let masterPw = null, sessionPin = null, me = null, media = [], liveQueue = [], watchSecs = 0, timer = null, channel = null;

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- helpers ----------
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v);
  }
  kids.flat().forEach(c => el.append(c instanceof Node ? c : document.createTextNode(c ?? '')));
  return el;
}
function show(...nodes) { document.onkeydown = null; $app.replaceChildren(...nodes); window.scrollTo(0, 0); }
const isWeekend = () => [0, 6].includes(new Date().getDay());
const limitFor = p => (isWeekend() ? p.weekend_limit_minutes : p.weekday_limit_minutes) + p.bonus_minutes_today;
const remaining = p => Math.max(0, limitFor(p) - p.minutes_watched_today);
const fmtMin = m => m >= 9000 ? 'Unlimited' : m + ' min';
const ytId = u => { const m = String(u || '').match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{11})/); return m ? m[1] : null; };
const loadYT = () => new Promise(res => {
  if (window.YT && YT.Player) return res();
  const prev = window.onYouTubeIframeAPIReady;
  window.onYouTubeIframeAPIReady = () => { if (prev) prev(); res(); };
  if (!document.getElementById('yt-api')) { const s = document.createElement('script'); s.id = 'yt-api'; s.src = 'https://www.youtube.com/iframe_api'; document.head.append(s); }
});

// ---------- login ----------
function loginScreen() {
  stopTimer(); leaveChannel(); me = null; masterPw = null; sessionPin = null;
  let pin = '';
  const dots = h('div', { class: 'dots' }, [0, 1, 2, 3].map(() => h('i')));
  const err = h('div', { class: 'err' });
  const paint = () => [...dots.children].forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const press = async d => {
    if (pin.length >= 4) return;
    pin += d; paint();
    if (pin.length === 4) {
      const { data, error } = await sb.rpc('login_pin', { input_pin: pin });
      if (error || !data) { err.textContent = 'That PIN did not match. Try again.'; pin = ''; paint(); return; }
      me = data; sessionPin = pin; await loadMedia(); listenForAlerts(); home();
    }
  };
  const keys = h('div', { class: 'keys' },
    ['1','2','3','4','5','6','7','8','9','',  '0','⌫'].map(k => k === '' ? h('span') :
      h('button', { onclick: () => { if (k === '⌫') { pin = pin.slice(0, -1); paint(); } else press(k); }, 'aria-label': k === '⌫' ? 'Delete' : k }, k)));
  setTimeout(() => { document.onkeydown = e => { if (/^[0-9]$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') { pin = pin.slice(0, -1); paint(); } }; const k = keys.querySelector('button'); if (k) k.focus(); }, 0);
  show(h('div', { class: 'wrap pin' }, h('h1', {}, 'Who is watching?'), h('p', { class: 'pill' }, 'Enter your 4-digit PIN'), dots, err, keys, h('p', {}, h('button', { class: 'mini', onclick: masterScreen }, 'Parent sign-in'))));
}

// ---------- data ----------
async function loadMedia() {
  const { data } = await sb.from('media_items').select('*').order('created_at', { ascending: false });
  media = data || [];
}
async function refreshMe() {
  if (!sessionPin) return;
  const { data } = await sb.rpc('login_pin', { input_pin: sessionPin });
  if (data) me = data;
}

// ---------- home ----------
function topbar(title) {
  const left = remaining(me);
  return h('div', { class: 'bar' },
    h('h2', { style: 'margin:0' }, title),
    h('div', { class: 'row', style: 'margin:0' },
      h('span', { class: 'pill' }, 'Time left: ', h('b', {}, me.is_parent ? 'Unlimited' : fmtMin(left))),
      h('button', { class: 'mini', onclick: loginScreen }, 'Switch')));
}
function home(filter = 'all') {
  const items = media.filter(m => filter === 'all' || m.category === filter);
  const tabs = h('div', { class: 'row' },
    ...['all', 'episode', 'podcast', 'clip'].map(c => h('button', { class: c === filter ? 'go' : '', onclick: () => home(c) }, c === 'all' ? 'Everything' : c[0].toUpperCase() + c.slice(1) + 's')),
    h('button', { onclick: () => playLive() }, '📺 Live TV'),
    h('button', { onclick: requestScreen }, 'Request a YouTuber'),
    me.is_parent ? h('button', { onclick: dashboard }, 'Parent dashboard') : '');
  const grid = h('div', { class: 'grid' }, items.length ? items.map(m =>
    h('button', { class: 'card', onclick: () => play(m) },
      h('div', { class: 'th', style: (m.thumbnail_url || ytId(m.video_url)) ? `background-image:url("${(m.thumbnail_url || `https://i.ytimg.com/vi/${ytId(m.video_url)}/hqdefault.jpg`).replace(/"/g, '')}")` : '' }),
      h('div', { class: 'tx' }, h('div', {}, m.title), h('small', {}, m.creator)))) : [h('p', { class: 'pill' }, 'Nothing here yet. Ask a parent to add videos.')]);
  show(h('div', { class: 'wrap' }, topbar('Family Stream'), tabs, grid));
}

// ---------- player ----------
function timesUp() {
  stopTimer();
  show(h('div', { class: 'wrap pin' }, h('h1', {}, 'That’s all for today'), h('p', {}, 'Your watch time is used up. Come back tomorrow, or ask a parent for bonus minutes.'),
    h('button', { class: 'go', onclick: async () => { await refreshMe(); remaining(me) > 0 ? home() : loginScreen(); } }, 'Check again')));
}
function startTimer(video) {
  stopTimer(); watchSecs = 0;
  timer = setInterval(async () => {
    if (video.paused || document.hidden && !video.dataset.audio) return;
    watchSecs++;
    if (watchSecs >= 60) {
      watchSecs = 0;
      if (me.is_parent) return;
      const { data } = await sb.rpc('add_watched_minutes', { profile_id: me.id, mins: 1 });
      if (data) me = { ...me, ...data };
      if (remaining(me) <= 0) { video.pause(); timesUp(); }
    }
  }, 1000);
}
function stopTimer() { clearInterval(timer); timer = null; }

function play(m) {
  if (!me.is_parent && remaining(me) <= 0) return timesUp();
  if (ytId(m.video_url)) return playYouTube(m, ytId(m.video_url));
  const video = h('video', { controls: '', playsinline: '', autoplay: '' });
  const art = h('div', { class: 'art' }, '🎧');
  const box = h('div', { id: 'player' }, video, art);
  const hasV = !!m.video_url, hasA = !!m.audio_url;
  let mode = hasV ? 'video' : 'audio';
  const setSrc = (keepTime) => {
    const t = keepTime ? video.currentTime : 0, was = keepTime ? !video.paused : true;
    video.src = mode === 'video' ? m.video_url : m.audio_url;
    video.dataset.audio = mode === 'audio' ? '1' : '';
    box.classList.toggle('audio', mode === 'audio');
    video.addEventListener('loadedmetadata', () => { try { video.currentTime = t; } catch (e) {} if (was) video.play().catch(() => {}); }, { once: true });
    toggle.textContent = mode === 'video' ? '🎧 Switch to audio' : '🎬 Switch to video';
  };
  const toggle = h('button', { class: 'go', onclick: () => { mode = mode === 'video' ? 'audio' : 'video'; setSrc(true); } });
  if (hasV && hasA) toggle.hidden = false; else toggle.hidden = true;
  const back = h('button', { onclick: () => { video.pause(); stopTimer(); home(); } }, '← Back');
  show(h('div', { class: 'wrap' }, h('div', { class: 'row' }, back, toggle), box, h('h2', { style: 'margin-top:12px' }, m.title), h('small', { class: 'pill' }, m.creator)));
  setSrc(false); startTimer(video);
}

async function playYouTube(m, yid) {
  const holder = h('div');
  const frame = h('div', { style: 'aspect-ratio:16/9;width:100%;border-radius:16px;overflow:hidden;background:#000' }, holder);
  let yt = null;
  const back = h('button', { onclick: () => { try { yt && yt.destroy(); } catch (e) {} window.__yt = null; stopTimer(); home(); } }, '← Back');
  show(h('div', { class: 'wrap' }, h('div', { class: 'row' }, back), frame, h('h2', { style: 'margin-top:12px' }, m.title), h('small', { class: 'pill' }, m.creator)));
  await loadYT();
  yt = new YT.Player(holder, { videoId: yid, width: '100%', height: '100%',
    playerVars: { rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, autoplay: 1, origin: location.origin },
    events: { onReady: e => e.target.playVideo() } });
  window.__yt = yt;
  startTimer({ dataset: {}, get paused() { try { return yt.getPlayerState() !== 1; } catch (e) { return true; } }, pause() { try { yt.pauseVideo(); } catch (e) {} } });
}

function playLive() {
  if (!me.is_parent && remaining(me) <= 0) return timesUp();
  const pool = media.filter(m => m.include_in_live_tv && m.video_url && !ytId(m.video_url));
  if (!pool.length) return alert('No videos are marked for Live TV yet.');
  const video = h('video', { playsinline: '', autoplay: '' });
  const box = h('div', { id: 'player', class: 'live' }, video);
  const next = () => {
    if (!liveQueue.length) liveQueue = [...pool].sort(() => Math.random() - 0.5);
    const m = liveQueue.pop(); video.src = m.video_url; label.textContent = m.title; video.play().catch(() => {});
  };
  const label = h('h2', { style: 'margin-top:12px' });
  video.addEventListener('ended', next);
  video.addEventListener('error', next);
  const tap = h('button', { class: 'go', onclick: () => { video.play(); tap.hidden = true; } }, '▶ Tap to start');
  show(h('div', { class: 'wrap' }, h('div', { class: 'row' }, h('button', { onclick: () => { video.pause(); stopTimer(); home(); } }, '← Back'), tap), box, label));
  next(); startTimer(video);
}

// ---------- request a YouTuber ----------
function requestScreen() {
  const name = h('input', { placeholder: 'Creator name' }), url = h('input', { placeholder: 'Channel or video link (optional)' }), why = h('input', { placeholder: 'Why do you like them? (optional)' });
  const msg = h('div', { class: 'err' });
  const send = h('button', { class: 'go', onclick: async () => {
    if (!name.value.trim()) { msg.textContent = 'Add a creator name first.'; return; }
    send.disabled = true;
    const { error } = await sb.rpc('submit_request', { input_pin: sessionPin, cname: name.value.trim(), curl: url.value.trim(), why: why.value.trim() });
    if (error) { msg.textContent = sessionPin ? (error.message || 'Could not send. Try again.') : 'Sign in with a child PIN to send a request.'; send.disabled = false; return; }
    show(h('div', { class: 'wrap pin' }, h('h1', {}, 'Request sent'), h('p', {}, 'A parent will take a look.'), h('button', { class: 'go', onclick: () => home() }, 'Back to videos')));
  } }, 'Send request');
  show(h('div', { class: 'wrap' }, topbar('Request a YouTuber'), h('div', { class: 'box' }, name, h('br'), url, h('br'), why, h('br'), msg, h('div', { class: 'row' }, send, h('button', { onclick: () => home() }, 'Cancel')))));
}

// ---------- parent mode ----------
function masterScreen() {
  const pw = h('input', { type: 'password', placeholder: 'Master password', autocomplete: 'current-password' });
  const err = h('div', { class: 'err' });
  const go = h('button', { class: 'go', onclick: async () => {
    const { error } = await sb.rpc('admin_login', { pw: pw.value });
    if (error) { err.textContent = 'That password did not match.'; return; }
    masterPw = pw.value; me = { name: 'Parent', is_parent: true }; await loadMedia(); dashboard();
  } }, 'Open parent mode');
  pw.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
  show(h('div', { class: 'wrap pin' }, h('h1', {}, 'Parent mode'), pw, err, h('div', { class: 'row', style: 'margin-top:12px' }, go, h('button', { onclick: loginScreen }, 'Back'))));
}

async function importCreator(name, channel) {
  const headers = { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY };
  if (SUPABASE_ANON_KEY.startsWith('eyJ')) headers.Authorization = 'Bearer ' + SUPABASE_ANON_KEY;
  let r;
  try { r = await fetch(SUPABASE_URL + '/functions/v1/import-creator', { method: 'POST', headers, body: JSON.stringify({ pw: masterPw, name, channel }) }); }
  catch (e) { throw new Error('Could not reach the import function. Is it deployed?'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || d.message || 'Import failed (' + r.status + ')');
  return d;
}
async function approveRequest(r) {
  const ch = prompt(`Approve "${r.creator_name}".\n\nPaste their YouTube channel link or @handle to add their latest videos.\nLeave empty to approve without adding videos.`, r.url || '');
  if (ch === null) return;
  try {
    let msg = 'Approved.';
    if (ch.trim()) { const d = await importCreator(r.creator_name, ch.trim()); msg = `Approved. Added ${d.added} new video(s) (${d.total} found).`; }
    const x = await sb.rpc('admin_set_request', { pw: masterPw, rid: r.id, status: 'approved' }); if (x.error) throw x.error;
    alert(msg); dashboard();
  } catch (e) { alert(e.message); }
}

async function dashboard() {
  const rpc = async (fn, a = {}) => { const r = await sb.rpc(fn, { pw: masterPw, ...a }); if (r.error) throw r.error; return r.data; };
  const run = (fn, a, after) => async () => { try { await rpc(fn, a); after ? after() : dashboard(); } catch (e) { alert(e.message); } };
  let profs, reqs, creators;
  try { [profs, reqs, creators] = await Promise.all([rpc('admin_list_profiles'), rpc('admin_list_requests'), rpc('admin_list_creators').catch(() => [])]); await loadMedia(); }
  catch (e) { alert(e.message); return loginScreen(); }
  const num = (v, w = 80) => h('input', { type: 'number', value: v, style: `width:${w}px` });

  const profBox = h('div', { class: 'box' }, h('h3', {}, 'Profiles and codes'), ...profs.map(p => {
    const nm = h('input', { value: p.name, style: 'width:140px' }), wd = num(p.weekday_limit_minutes), we = num(p.weekend_limit_minutes);
    const pin = h('input', { value: p.pin_code, maxlength: 4, inputmode: 'numeric', style: 'width:80px' });
    return h('div', { class: 'box', style: 'background:var(--surf2)' },
      h('small', { style: 'color:var(--dim)' }, `Today: ${p.minutes_watched_today} min used, +${p.bonus_minutes_today} bonus`),
      h('div', { class: 'row', style: 'margin-top:8px;align-items:center' }, nm, 'Weekday', wd, 'Weekend', we, '4-digit PIN', pin,
        h('button', { class: 'mini go', onclick: () => run('admin_save_profile', { pid: p.id, pname: nm.value, wd: +wd.value, we: +we.value, ppin: pin.value }, () => { alert('Saved'); dashboard(); })() }, 'Save')),
      h('div', { class: 'row' },
        ...[15, 30, -15].map(n => h('button', { class: 'mini', onclick: run('admin_bonus', { pid: p.id, mins: n }) }, (n > 0 ? '+' : '') + n + ' min today')),
        h('button', { class: 'mini go', onclick: async () => { try { const d = await rpc('admin_get_profile', { pid: p.id }); me = { ...d, is_parent: true }; await loadMedia(); home(); } catch (e) { alert(e.message); } } }, 'Open as ' + p.name),
        h('button', { class: 'mini bad', onclick: () => confirm('Delete ' + p.name + '?') && run('admin_delete_profile', { pid: p.id })() }, 'Delete')));
  }));

  const an = h('input', { placeholder: 'New profile name' }), ap = h('input', { placeholder: '4-digit PIN', maxlength: 4, inputmode: 'numeric' });
  const addBox = h('div', { class: 'box' }, h('h3', {}, 'Add a profile'), h('div', { class: 'row' }, an, ap,
    h('button', { class: 'go', onclick: run('admin_add_profile', { get pname() { return an.value; }, get ppin() { return ap.value; }, wd: 45, we: 90 }) }, 'Add')));

  const mp = h('input', { type: 'password', placeholder: 'New master password (8+ characters)', autocomplete: 'new-password' });
  const mpBox = h('div', { class: 'box' }, h('h3', {}, 'Master password'), h('div', { class: 'row' }, mp,
    h('button', { class: 'go', onclick: async () => { try { await rpc('admin_change_master', { newpw: mp.value }); masterPw = mp.value; mp.value = ''; alert('Master password changed'); } catch (e) { alert(e.message); } } }, 'Change')));

  const target = h('select', {}, h('option', { value: '' }, 'Everyone'), ...profs.map(p => h('option', { value: p.id }, p.name)));
  const text = h('input', { placeholder: 'Message, e.g. “Dinner’s ready!”' });
  const speak = h('input', { type: 'checkbox', checked: '', style: 'width:auto' }), stop = h('input', { type: 'checkbox', checked: '', style: 'width:auto' });
  const alertBox = h('div', { class: 'box' }, h('h3', {}, 'Attention grabber'), target, h('br'), text,
    h('div', { class: 'row', style: 'margin-top:8px;align-items:center' }, speak, 'Speak aloud', stop, 'Pause playback',
      h('button', { class: 'go', onclick: async () => { if (!text.value.trim()) return; try { await rpc('admin_send_alert', { target: target.value || null, msg: text.value.trim(), speak: speak.checked, stop: stop.checked }); text.value = ''; alert('Sent'); } catch (e) { alert(e.message); } } }, 'Send now')));

  const reqBox = h('div', { class: 'box' }, h('h3', {}, 'Requests'), reqs.length ? h('table', {}, ...reqs.map(r => h('tr', {},
    h('td', {}, h('b', {}, r.creator_name), h('br'), h('small', {}, `${r.who || 'Someone'} · ${r.status}${r.reason ? ' · ' + r.reason : ''}`)),
    h('td', {}, r.url ? h('a', { href: r.url, target: '_blank', rel: 'noopener', style: 'color:var(--gold)' }, 'link') : ''),
    h('td', {}, h('button', { class: 'mini go', onclick: () => approveRequest(r) }, '✓'), ' ', h('button', { class: 'mini', onclick: run('admin_set_request', { rid: r.id, status: 'denied' }) }, '✗'))))) : h('small', {}, 'No requests yet.'));

  const f = {};
  ['title', 'creator', 'video_url', 'audio_url', 'thumbnail_url'].forEach(k => f[k] = h('input', { placeholder: k === 'video_url' ? 'video url or YouTube link (https://…)' : k.replace('_', ' ') + (k.includes('url') ? ' (https://…)' : '') }));
  f.category = h('select', {}, ...['episode', 'podcast', 'clip'].map(c => h('option', {}, c)));
  f.recorded_on = h('input', { type: 'date', 'aria-label': 'Date recorded' });
  const keep = h('input', { type: 'checkbox', style: 'width:auto' });
  const mediaBox = h('div', { class: 'box' }, h('h3', {}, 'Media'),
    h('small', { style: 'color:var(--dim)' }, 'Date recorded decides when a video is cleaned up. Tick “Keep forever” to protect a video.'),
    h('div', { class: 'row', style: 'margin-top:8px;align-items:center' }, ...Object.values(f), keep, 'Keep forever',
    h('button', { class: 'go', onclick: async () => { if (!f.title.value || !f.creator.value) return alert('Title and creator are required.'); if (!f.recorded_on.value) return alert('Pick the date this video was recorded.');
      try { await rpc('admin_add_media', { t: f.title.value, c: f.creator.value, cat: f.category.value, v: f.video_url.value || null, a: f.audio_url.value || null, th: f.thumbnail_url.value || null, rd: f.recorded_on.value, keep: keep.checked }); dashboard(); } catch (e) { alert(e.message); } } }, 'Add')),
    h('table', {}, ...media.map(m => h('tr', {}, h('td', {}, m.title, h('br'), h('small', {}, `${m.creator} · recorded ${m.recorded_on || 'no date'}`)),
      h('td', {}, h('button', { class: 'mini', onclick: run('admin_set_live', { mid: m.id, on_: !m.include_in_live_tv }) }, m.include_in_live_tv ? 'Live TV: on' : 'Live TV: off'),
        ' ', h('button', { class: 'mini' + (m.keep_forever ? ' go' : ''), onclick: run('admin_set_keep', { mid: m.id, keep: !m.keep_forever }) }, m.keep_forever ? 'Kept forever' : 'Keep')),
      h('td', {}, h('button', { class: 'mini bad', onclick: () => confirm('Delete ' + m.title + '?') && run('admin_delete_media', { mid: m.id })() }, 'Delete'))))));

  const cutoff = new Date().getFullYear() - 2;
  const cleanBox = h('div', { class: 'box' }, h('h3', {}, 'Old video cleanup'),
    h('p', {}, `Videos recorded before January 1, ${cutoff} are removed from the app every night. The cutoff moves up one year each January. Videos marked “Keep forever” are never removed.`),
    h('button', { class: 'bad', onclick: async () => { try { const n = await rpc('admin_count_old');
      if (!n) return alert('Nothing is old enough to remove.');
      if (confirm(`Remove ${n} video(s) recorded before ${cutoff}? This cannot be undone.`)) { await rpc('admin_prune_old'); dashboard(); } } catch (e) { alert(e.message); } } }, 'Remove old videos now'));

  const cn = h('input', { placeholder: 'Creator name (optional)' }), cl = h('input', { placeholder: 'YouTube channel link or @handle' });
  const addBtn = h('button', { class: 'go', onclick: async () => {
    if (!cl.value.trim()) return alert('Paste the creator’s YouTube channel link or @handle.');
    addBtn.disabled = true; addBtn.textContent = 'Importing…';
    try { const d = await importCreator(cn.value.trim(), cl.value.trim()); alert(`Added ${d.added} new video(s) from ${d.name} (${d.total} found).`); dashboard(); }
    catch (e) { alert(e.message); addBtn.disabled = false; addBtn.textContent = 'Add creator and import videos'; }
  } }, 'Add creator and import videos');
  const creatorBox = h('div', { class: 'box' }, h('h3', {}, 'Approved creators (YouTube)'),
    h('small', { style: 'color:var(--dim)' }, 'Adds the creator’s latest videos (about 15). New uploads are not added by themselves: press Refresh. Look over the Media list afterward and delete anything you don’t want.'),
    h('div', { class: 'row', style: 'margin-top:8px' }, cn, cl, addBtn),
    creators.length ? h('table', {}, ...creators.map(c => h('tr', {},
      h('td', {}, h('b', {}, c.name), h('br'), h('small', {}, 'last imported ' + String(c.last_imported || 'never').slice(0, 10))),
      h('td', {}, h('button', { class: 'mini', onclick: async (ev) => { ev.target.disabled = true; ev.target.textContent = '…';
        try { const d = await importCreator(c.name, c.channel_id); alert(`Added ${d.added} new video(s) (${d.total} found).`); dashboard(); } catch (e) { alert(e.message); dashboard(); } } }, 'Refresh')),
      h('td', {}, h('button', { class: 'mini bad', onclick: async () => { if (!confirm('Remove ' + c.name + '?')) return;
        const alsoVideos = confirm('Also remove their videos from the app?\n\nOK = remove videos too\nCancel = keep the videos');
        try { await rpc('admin_delete_creator', { cid: c.id, remove_videos: alsoVideos }); dashboard(); } catch (e) { alert(e.message); } } }, 'Remove'))))) : h('small', {}, 'No creators yet.'));

  show(h('div', { class: 'wrap' }, topbar('Parent dashboard'), h('div', { class: 'row' }, h('button', { onclick: () => home() }, '← Back to videos')), profBox, addBox, alertBox, reqBox, creatorBox, mediaBox, cleanBox, mpBox));
}

// ---------- attention grabber ----------
function listenForAlerts() {
  leaveChannel();
  channel = sb.channel('alerts').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'attention_alerts' }, ({ new: a }) => {
    if (!a.is_active || me.is_parent) return;
    if (a.target_profile_id && a.target_profile_id !== me.id) return;
    if (a.stop_playback) { document.querySelectorAll('video').forEach(v => v.pause()); try { window.__yt && window.__yt.pauseVideo(); } catch (e) {} }
    const ov = h('div', { class: 'overlay alert', role: 'alertdialog' }, h('h1', {}, a.message), h('button', { class: 'go', style: 'font-size:22px', onclick: () => { speechSynthesis.cancel(); ov.remove(); } }, 'Got it'));
    document.body.append(ov);
    if (a.speak_aloud && 'speechSynthesis' in window) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(a.message)); }
  }).subscribe();
}
function leaveChannel() { if (channel) { sb.removeChannel(channel); channel = null; } }

loginScreen();

// ---------- TV remote: arrow keys move between buttons ----------
addEventListener('keydown', e => {
  const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
  if (!d) return;
  const cur = document.activeElement, tag = cur ? cur.tagName : '';
  if (tag === 'VIDEO' || tag === 'SELECT' || tag === 'IFRAME') return;
  if (tag === 'INPUT' && d[1] === 0) return;
  const els = [...document.querySelectorAll('button, input, select, a[href]')].filter(x => !x.disabled && x.offsetParent);
  if (!els.length) return;
  if (!cur || !els.includes(cur)) { els[0].focus(); e.preventDefault(); return; }
  const c = cur.getBoundingClientRect(), cx = c.x + c.width / 2, cy = c.y + c.height / 2;
  let best = null, bs = Infinity;
  for (const el of els) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect(), dx = r.x + r.width / 2 - cx, dy = r.y + r.height / 2 - cy;
    const along = dx * d[0] + dy * d[1];
    if (along <= 1) continue;
    const score = along + (Math.abs(dx * d[1]) + Math.abs(dy * d[0])) * 2;
    if (score < bs) { bs = score; best = el; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); e.preventDefault(); }
});

// =====================================================================
// V3 ADD-ONS. Only added: every line above this comment is exactly as before.
// Nothing old is hidden or switched off. The old way always runs first;
// the new code adds a second way as a backup, or extra buttons beside the old ones.
// =====================================================================

// ---------- a nicer look (extra CSS layered on top of the old styles) ----------
(function () {
  const css = `
body{background:radial-gradient(1100px 560px at 8% -8%,#1f4e5d 0%,transparent 60%),radial-gradient(900px 500px at 100% 0%,#2b3f66 0%,transparent 55%),#0f2830;background-attachment:fixed;font-family:ui-rounded,"SF Pro Rounded","Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.wrap{padding:20px 18px 64px}
h1{font-size:clamp(30px,6vw,46px);font-weight:800;letter-spacing:-.5px}
h2{font-weight:800;letter-spacing:-.3px}
.bar{position:sticky;top:0;z-index:5;margin:-20px -18px 18px;padding:14px 18px;background:linear-gradient(180deg,rgba(15,40,48,.97),rgba(15,40,48,.8));backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-bottom:1px solid rgba(255,255,255,.07)}
button{font-weight:600;border-radius:14px;transition:transform .12s ease,background .15s ease,box-shadow .15s ease;background:rgba(255,255,255,.1)}
button:hover{transform:translateY(-1px);background:rgba(255,255,255,.16)}
button:active{transform:scale(.98)}
button.go{background:linear-gradient(180deg,#ffd27a,#f6b93b);color:#2a1d00;box-shadow:0 6px 18px rgba(246,185,59,.25)}
button.go:hover{background:linear-gradient(180deg,#ffdc8f,#f8c04a)}
button.bad{background:#ef6a5e;color:#fff}
button.big{padding:16px 26px;font-size:18px}
input,select{background:rgba(255,255,255,.07);border:1.5px solid rgba(255,255,255,.14);border-radius:14px}
input:focus,select:focus{border-color:#f6b93b;outline:none;box-shadow:0 0 0 4px rgba(246,185,59,.2)}
.pill{background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.08)}
.grid{gap:18px;grid-template-columns:repeat(auto-fill,minmax(190px,1fr))}
.card{background:#194150;border-radius:20px;overflow:hidden;box-shadow:0 10px 24px rgba(0,0,0,.28);transition:transform .15s ease,box-shadow .15s ease}
.card:hover{transform:translateY(-4px);box-shadow:0 18px 34px rgba(0,0,0,.42)}
.card .th{position:relative;aspect-ratio:16/9;background-color:#21566a;background-size:cover;background-position:center}
.card .th::after{content:"\\25B6";position:absolute;right:10px;bottom:10px;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:rgba(0,0,0,.58);color:#fff;font-size:12px;padding-left:2px}
.card .tx{padding:12px 14px 15px}
.card .tx div{font-weight:700;line-height:1.25}
.box{background:linear-gradient(180deg,rgba(255,255,255,.06),rgba(255,255,255,.025));border:1px solid rgba(255,255,255,.08);border-radius:20px;padding:18px;box-shadow:0 8px 22px rgba(0,0,0,.2)}
.box h3{font-size:19px;font-weight:800;margin-bottom:.6em}
.dots i{width:20px;height:20px;border-width:2px;transition:all .15s ease}
.dots i.on{transform:scale(1.15);box-shadow:0 0 14px rgba(246,185,59,.6)}
.keys{gap:12px}
.keys button{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.1);border-radius:20px;font-weight:700}
.overlay{backdrop-filter:blur(6px)}
.overlay.alert{background:linear-gradient(160deg,#ffd27a,#f6b93b);animation:v3pop .25s ease}
.overlay .bell{font-size:72px;animation:v3ring 1s ease infinite}
@keyframes v3pop{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}
@keyframes v3ring{0%,100%{transform:rotate(0)}15%{transform:rotate(14deg)}30%{transform:rotate(-12deg)}45%{transform:rotate(8deg)}60%{transform:rotate(-6deg)}}
.ytframe{aspect-ratio:16/9;width:100%;border-radius:20px;overflow:hidden;background:#000;box-shadow:0 18px 40px rgba(0,0,0,.45)}
.ytframe iframe{width:100%;height:100%;border:0;display:block}
.ytmsg{margin-top:12px;padding:14px 16px;border-radius:14px;background:rgba(239,106,94,.16);border:1px solid rgba(239,106,94,.5)}
.yt-add{display:flex;gap:10px;flex-wrap:wrap}
.yt-add input{flex:1;min-width:200px;font-size:18px;padding:16px}
.ytstatus{min-height:1.4em;margin-top:10px;color:#a9c5ca}
.ytstatus.busy{color:#ffd27a}.ytstatus.ok{color:#5ad19a}.ytstatus.bad{color:#ef6a5e}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.chip{display:inline-flex;align-items:center;gap:4px;background:rgba(255,255,255,.09);padding:4px 4px 4px 14px;border-radius:99px}
.chip button{padding:6px 10px;font-size:14px;background:rgba(255,255,255,.1);border-radius:99px}
.toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:99;max-width:90vw;background:#0b1f26;border:1px solid rgba(255,255,255,.18);padding:12px 18px;border-radius:14px;box-shadow:0 12px 30px rgba(0,0,0,.4)}
#alertdot{position:fixed;left:14px;bottom:12px;z-index:4;display:flex;align-items:center;gap:7px;font-size:12px;color:#a9c5ca}
#alertdot i{width:8px;height:8px;border-radius:50%;background:#5ad19a;box-shadow:0 0 8px #5ad19a}
#alertdot.off i{background:#ef6a5e;box-shadow:0 0 8px #ef6a5e}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;
  const st = document.createElement('style'); st.id = 'v3-style'; st.textContent = css; document.head.append(st);
  const rf = document.createElement('meta'); rf.name = 'referrer'; rf.content = 'strict-origin-when-cross-origin'; document.head.append(rf);
})();

function toast(msg, ms = 3800) { const t = h('div', { class: 'toast' }, msg); document.body.append(t); setTimeout(() => t.remove(), ms); }

// ---------- ATTENTION GRABBER: old live listener still runs; this adds a second way (checking every 4 seconds) ----------
window.__shownAlerts = [];
new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => {
  if (n.nodeType === 1 && n.classList && n.classList.contains('overlay') && n.classList.contains('alert')) {
    window.__shownAlerts.push({ text: (n.querySelector('h1') || {}).textContent, at: Date.now() });
  }
}))).observe(document.body, { childList: true });

function showAlertOverlay(message, speak) {
  const old = document.querySelector('.overlay.alert'); if (old) old.remove();
  const ov = h('div', { class: 'overlay alert', role: 'alertdialog' }, h('div', { class: 'bell' }, '🔔'), h('h1', {}, message),
    h('button', { class: 'go', style: 'font-size:22px', onclick: () => { try { speechSynthesis.cancel(); } catch (e) {} ov.remove(); } }, 'Got it'));
  document.body.append(ov);
  if (speak && 'speechSynthesis' in window) { try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(message)); } catch (e) {} }
  if (navigator.vibrate) { try { navigator.vibrate([200, 100, 200]); } catch (e) {} }
}
function setAlertDot(on) {
  let d = document.getElementById('alertdot');
  if (on === null) { if (d) d.remove(); return; }
  if (!d) { d = h('div', { id: 'alertdot' }, h('i'), h('span')); document.body.append(d); }
  d.className = on ? '' : 'off';
  d.querySelector('span').textContent = on ? 'Parent alerts on' : 'Parent alerts off';
}
function startAlertPolling() {
  clearInterval(window.__alertPoll);
  const seen = new Set(); let since = null;
  const handle = a => {
    if (!a || seen.has(a.id)) return; seen.add(a.id);
    if (!a.is_active || !me || me.is_parent) return;
    if (a.target_profile_id && a.target_profile_id !== me.id) return;
    // the old live listener may already have shown it: do not show it twice
    if (window.__shownAlerts.some(s => s.text === a.message && Date.now() - s.at < 9000)) return;
    if (a.stop_playback) { document.querySelectorAll('video').forEach(v => v.pause()); try { window.__yt && window.__yt.pauseVideo(); } catch (e) {} }
    showAlertOverlay(a.message, a.speak_aloud);
  };
  sb.from('attention_alerts').select('id,created_at').order('created_at', { ascending: false }).limit(1).then(({ data, error }) => {
    if (error) { setAlertDot(false); return; }
    if (data && data[0]) { since = data[0].created_at; seen.add(data[0].id); } else since = '1970-01-01T00:00:00+00:00';
    setAlertDot(true);
  });
  window.__alertPoll = setInterval(async () => {
    if (!since) return;
    const { data, error } = await sb.from('attention_alerts').select('*').gt('created_at', since).order('created_at', { ascending: true });
    if (error) return;
    (data || []).forEach(a => { handle(a); if (a.created_at > since) since = a.created_at; });
  }, 4000);
}
const _listenForAlertsV1 = listenForAlerts;
listenForAlerts = function () { _listenForAlertsV1(); startAlertPolling(); };
const _leaveChannelV1 = leaveChannel;
leaveChannel = function () { clearInterval(window.__alertPoll); setAlertDot(null); _leaveChannelV1(); };

// ---------- YOUTUBE PLAYER: old player still used; this adds clear error messages and a backup if YouTube's script fails ----------
function showYtMessage(code) {
  const why = { 2: 'This video link looks wrong.', 5: 'The player had a problem. Try again.', 100: 'This video was removed or is private.', 101: 'The owner does not allow this video to play outside YouTube.', 150: 'The owner does not allow this video to play outside YouTube.', 153: 'YouTube could not start the player here.' };
  const text = (why[code] || 'This video cannot play here.') + ' (code ' + code + ')' + (me && me.is_parent ? ' Delete it from Media and try another.' : ' Pick another video.');
  let box = document.querySelector('.ytmsg');
  if (!box) { box = h('div', { class: 'ytmsg' }); const wrap = document.querySelector('#app .wrap'); if (wrap) wrap.insertBefore(box, wrap.children[2] || null); }
  box.textContent = text;
}
function playYouTubeBackup(m, yid) {
  const frame = h('div', { class: 'ytframe' }, h('iframe', { src: 'https://www.youtube-nocookie.com/embed/' + yid + '?rel=0&playsinline=1&modestbranding=1', allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowfullscreen: '' }));
  const back = h('button', { onclick: () => { stopTimer(); home(); } }, '← Back');
  show(h('div', { class: 'wrap' }, h('div', { class: 'row' }, back), frame, h('h2', { style: 'margin-top:12px' }, m.title), h('small', { class: 'pill' }, m.creator)));
  startTimer({ dataset: {}, get paused() { return document.hidden; }, pause() { frame.replaceChildren(); } });
}
let _ytWrapped = false;
const _playYouTubeV1 = playYouTube;
playYouTube = async function (m, yid) {
  try { await Promise.race([loadYT(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))]); }
  catch (e) { return playYouTubeBackup(m, yid); }
  if (!_ytWrapped && window.YT && YT.Player) {
    const Orig = YT.Player;
    YT.Player = function (el, opts) {
      opts = opts || {}; opts.events = opts.events || {};
      const prev = opts.events.onError;
      opts.events.onError = ev => { showYtMessage(ev.data); if (prev) prev(ev); };
      return new Orig(el, opts);
    };
    _ytWrapped = true;
  }
  return _playYouTubeV1(m, yid);
};

// ---------- ADD A YOUTUBER: old way (edge function) tried first; new way (inside Supabase) is the backup ----------
const ytStatus = m => { if (window.__ytStatus) window.__ytStatus(m); };
async function importCreatorSql(name, channel) {
  const call = async (fn, args) => { const r = await sb.rpc(fn, { pw: masterPw, ...args }); if (r.error) throw new Error(r.error.message); return r.data; };
  const waitFor = async (fn, args) => {
    for (let i = 0; i < 25; i++) {
      await new Promise(r => setTimeout(r, i ? 1200 : 1500));
      const d = await call(fn, args);
      if (d && d.ready) { if (d.error) throw new Error(d.error); return d; }
    }
    throw new Error('YouTube took too long to answer. Please try again.');
  };
  const input = String(channel || name || '').trim();
  if (!input) throw new Error('Type a name or paste a link.');
  let cid = (input.match(/UC[\w-]{22}/) || [])[0];
  if (!cid) {
    let url; const short = input.match(/youtu\.be\/([A-Za-z0-9_-]{11})/);
    if (short) url = 'https://www.youtube.com/watch?v=' + short[1];
    else if (input.startsWith('@')) url = 'https://www.youtube.com/' + input;
    else if (/^https?:\/\/(www\.|m\.)?youtube\.com\//i.test(input)) url = input.replace(/^http:/i, 'https:').replace('://m.', '://www.');
    else if (/^https?:\/\//i.test(input)) throw new Error('That is not a YouTube link.');
    else url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(input) + '&sp=EgIQAg%3D%3D';
    ytStatus('Finding the channel…');
    const d = await waitFor('admin_yt_channel_from', { rid: await call('admin_yt_fetch', { u: url }) });
    cid = d.channel_id;
    if (!cid) throw new Error('Could not find that channel. Try pasting its YouTube link.');
  }
  ytStatus('Reading their videos…');
  const rid = await call('admin_yt_fetch', { u: 'https://www.youtube.com/feeds/videos.xml?channel_id=' + cid });
  const out = await waitFor('admin_yt_import', { rid, cid, curl: input.slice(0, 300) });
  return { added: out.added, total: out.total, name: out.name };
}
const _importCreatorV1 = importCreator;
importCreator = async function (name, channel) {
  try { return await _importCreatorV1(name, channel); }
  catch (oldWayError) { ytStatus('Trying another way…'); return await importCreatorSql(name, channel); }
};

// one-tap approve beside the old ✓ (the old ✓ still works exactly as before)
async function autoApprove(r) {
  if (!confirm(`Approve "${r.creator_name}" and add their latest videos automatically?`)) return;
  try {
    let msg = 'Approved.';
    try { const d = await importCreator(r.creator_name, r.url || ''); msg = `Approved. Added ${d.added} new video(s) from ${d.name}.`; }
    catch (e) { if (!confirm(`Couldn’t add videos automatically (${e.message}).\n\nApprove anyway, without videos?`)) return; msg = 'Approved without videos.'; }
    const x = await sb.rpc('admin_set_request', { pw: masterPw, rid: r.id, status: 'approved' });
    if (x.error) throw x.error;
    toast(msg); dashboard();
  } catch (e) { alert(e.message); }
}

function buildQuickAdd(creators) {
  const input = h('input', { placeholder: 'Type a YouTuber’s name, or paste a link', 'aria-label': 'YouTuber name or link', autocomplete: 'off' });
  const status = h('div', { class: 'ytstatus' });
  const btn = h('button', { class: 'go big', onclick: () => go() }, 'Add');
  async function go() {
    const q = input.value.trim();
    if (!q) { status.className = 'ytstatus bad'; status.textContent = 'Type a name or paste a link first.'; return; }
    btn.disabled = true; input.disabled = true; status.className = 'ytstatus busy'; status.textContent = 'Working…';
    window.__ytStatus = m => { status.textContent = m; };
    try {
      const d = await importCreator('', q);
      status.className = 'ytstatus ok'; status.textContent = `Added ${d.added} new video(s) from ${d.name}. Look through Media and delete anything you don’t want.`;
      toast(`Added ${d.added} video(s) from ${d.name}`); input.value = '';
      setTimeout(() => { if (document.getElementById('v3-quickadd')) dashboard(); }, 2500);
    } catch (e) { status.className = 'ytstatus bad'; status.textContent = e.message || 'That did not work.'; }
    btn.disabled = false; input.disabled = false;
  }
  input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  const chips = creators.length ? h('div', { class: 'chips' }, ...creators.map(c => h('span', { class: 'chip' }, c.name,
    h('button', { title: 'Get their newest videos', onclick: async () => {
      window.__ytStatus = m => { status.textContent = m; }; status.className = 'ytstatus busy'; status.textContent = 'Refreshing ' + c.name + '…';
      try { const d = await importCreator(c.name, c.channel_id); status.className = 'ytstatus ok'; status.textContent = `Added ${d.added} new video(s) from ${d.name}.`; toast(`Added ${d.added} new video(s)`); }
      catch (e) { status.className = 'ytstatus bad'; status.textContent = e.message; } } }, '↻'))))
    : h('small', { style: 'display:block;margin-top:10px;color:#a9c5ca' }, 'No YouTubers added yet.');
  return h('div', { class: 'box', id: 'v3-quickadd' }, h('h3', {}, '➕ Quick add a YouTuber'),
    h('small', { style: 'color:#a9c5ca' }, 'Type a name and press Add. The app finds the channel and adds their latest videos (about 15). Press ↻ later for new uploads. The older form further down still works too.'),
    h('div', { class: 'yt-add', style: 'margin-top:12px' }, input, btn), status, chips);
}

async function decorateDashboard() {
  const wrap = document.querySelector('#app .wrap'); if (!wrap) return;
  const title = b => ((b.querySelector('h3') || {}).textContent || '');
  const boxes = [...wrap.querySelectorAll('.box')];
  const ag = boxes.find(b => title(b).startsWith('Attention grabber'));
  if (ag) {
    const msg = ag.querySelector('input[placeholder^="Message"]');
    ag.append(h('button', { class: 'mini', style: 'margin-top:10px', onclick: () => showAlertOverlay((msg && msg.value) || 'This is a test message', true) }, 'Preview on this screen'),
      h('small', { style: 'display:block;margin-top:8px;color:#a9c5ca' }, 'Kids’ screens show it within a few seconds while the app is open. They show “Parent alerts on” at the bottom left.'));
  }
  const rb = boxes.find(b => title(b) === 'Requests');
  if (rb) {
    const rr = await sb.rpc('admin_list_requests', { pw: masterPw });
    [...rb.querySelectorAll('tr')].forEach((tr, i) => { const r = (rr.data || [])[i]; if (!r) return;
      tr.lastElementChild.append(' ', h('button', { class: 'mini go', title: 'Find this YouTuber automatically and add their videos', onclick: () => autoApprove(r) }, '⚡ Auto')); });
  }
  const r = await sb.rpc('admin_list_creators', { pw: masterPw });
  const box = buildQuickAdd(Array.isArray(r.data) ? r.data : []);
  const first = wrap.querySelector('.box');
  if (first) wrap.insertBefore(box, first); else wrap.append(box);
}
const _dashboardV1 = dashboard;
dashboard = async function () { await _dashboardV1(); try { await decorateDashboard(); } catch (e) { console.error(e); } };

// ---------- V3b: see your videos right at the top of the parent dashboard (added; nothing removed) ----------
function addVideoCounts() {
  const box = document.getElementById('v3-quickadd');
  if (!box || document.getElementById('v3-counts')) return;
  const list = Array.isArray(media) ? media : [];
  const yt = list.filter(m => ytId(m.video_url));
  const newest = list.slice(0, 6);
  const panel = h('div', { id: 'v3-counts', style: 'margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,.1)' },
    h('div', { style: 'font-weight:700' }, `📺 ${list.length} video(s) in your list` + (yt.length ? ` (${yt.length} from YouTube)` : '')),
    newest.length
      ? h('ul', { style: 'margin:8px 0 0;padding-left:20px;color:#a9c5ca' }, ...newest.map(m => h('li', {}, m.title + ' — ' + m.creator)))
      : h('small', { style: 'display:block;margin-top:6px;color:#a9c5ca' }, 'Nothing in your list yet.'),
    h('button', { class: 'mini', style: 'margin-top:10px', onclick: () => {
      const mb = [...document.querySelectorAll('.box')].find(b => ((b.querySelector('h3') || {}).textContent || '') === 'Media');
      if (mb) mb.scrollIntoView({ behavior: 'smooth' });
    } }, 'Jump to the full Media list ↓'));
  box.append(panel);
  box.querySelectorAll('.chip').forEach(ch => {
    const nm = ch.firstChild && ch.firstChild.textContent;
    const n = list.filter(m => m.creator === nm).length;
    ch.insertBefore(document.createTextNode(' · ' + n + ' video(s)  '), ch.children[0]);
  });
}
const _dashboardV3 = dashboard;
dashboard = async function () { await _dashboardV3(); try { addVideoCounts(); } catch (e) { console.error(e); } };

// =====================================================================
// V4 ADD-ONS (added only). Fixes "videos and alerts not showing": a new Supabase project does not
// let the public side read tables directly, so the old reads came back empty without any error.
// The old reads still run first; these add a backup way that goes through database functions.
// =====================================================================
const _loadMediaV1 = loadMedia;
loadMedia = async function () {
  await _loadMediaV1();
  window.__mediaErr = null;
  if (!media || !media.length) {
    try {
      const r = await sb.rpc('app_media');
      if (r.error) window.__mediaErr = r.error.message; else if (Array.isArray(r.data)) media = r.data;
    } catch (e) { window.__mediaErr = e.message; }
  }
};

function startAlertPollingRpc() {
  clearInterval(window.__alertPoll2);
  let since = null; const seen = new Set();
  const handle = a => {
    if (!a || seen.has(a.id)) return; seen.add(a.id);
    if (!a.is_active || !me || me.is_parent) return;
    if (a.target_profile_id && a.target_profile_id !== me.id) return;
    if (window.__shownAlerts.some(s => s.text === a.message && Date.now() - s.at < 9000)) return;
    if (a.stop_playback) { document.querySelectorAll('video').forEach(v => v.pause()); try { window.__yt && window.__yt.pauseVideo(); } catch (e) {} }
    showAlertOverlay(a.message, a.speak_aloud);
  };
  sb.rpc('app_latest_alert').then(({ data, error }) => {
    if (error) return;
    if (data) { since = data.created_at; seen.add(data.id); } else since = '1970-01-01T00:00:00+00:00';
    setAlertDot(true);
  });
  window.__alertPoll2 = setInterval(async () => {
    if (!since) return;
    const { data, error } = await sb.rpc('app_alerts_since', { since });
    if (error) return;
    setAlertDot(true);
    (Array.isArray(data) ? data : []).forEach(a => { handle(a); if (a.created_at > since) since = a.created_at; });
  }, 4000);
}
const _listenForAlertsV3 = listenForAlerts;
listenForAlerts = function () { _listenForAlertsV3(); startAlertPollingRpc(); };
const _leaveChannelV3 = leaveChannel;
leaveChannel = function () { clearInterval(window.__alertPoll2); _leaveChannelV3(); };

function noteMediaErr() {
  const p = document.getElementById('v3-counts');
  if (!p || !window.__mediaErr || (media && media.length)) return;
  p.append(h('div', { class: 'ytmsg' }, '⚠️ The app could not read your video list (' + window.__mediaErr + '). Run the file setup-fix-visibility.sql in Supabase, then reload.'));
}
const _dashboardV3b = dashboard;
dashboard = async function () { await _dashboardV3b(); try { noteMediaErr(); } catch (e) { console.error(e); } };

// ---------- V4b: layout fallbacks for older TV browsers (added CSS only) ----------
(function () {
  const st = document.createElement('style'); st.id = 'v4-compat-style';
  st.textContent = `
.overlay{top:0;left:0;right:0;bottom:0}
@supports not (aspect-ratio: 1 / 1){
  .card .th{height:0;padding-top:56.25%}
  .ytframe{height:0;padding-top:56.25%;position:relative}
  .ytframe iframe,.ytframe>div{position:absolute;top:0;left:0;width:100%;height:100%}
}`;
  document.head.append(st);
})();

// =====================================================================
// V5 ADD-ON (added only): a "System check" button on the parent dashboard.
// It tests the real database, permissions, video list, alerts and YouTube lookup, and says what to fix.
// =====================================================================
function addSelfCheck() {
  const quick = document.getElementById('v3-quickadd');
  if (!quick || document.getElementById('v5-check')) return;
  const out = h('div', { style: 'margin-top:10px' });
  const note = h('div', { style: 'margin-top:12px;font-weight:700' });
  const add = (state, text, fix) => out.append(h('div', { style: 'padding:7px 0;border-top:1px solid rgba(255,255,255,.08)' },
    (state === 'ok' ? '✅ ' : state === 'bad' ? '❌ ' : '⚠️ ') + text,
    fix ? h('div', { style: 'color:#ffd27a;font-size:14px;margin-top:3px' }, 'Fix: ' + fix) : ''));
  let good = 0, total = 0;
  const check = (state, text, fix) => { total++; if (state === 'ok') good++; add(state, text, fix); };
  const missing = e => e && /does not exist|could not find|not found|schema cache|404/i.test(e.message || '');
  const run = async btn => {
    btn.disabled = true; btn.textContent = 'Checking…'; out.replaceChildren(); note.textContent = ''; good = 0; total = 0;
    const call = (fn, args) => sb.rpc(fn, Object.assign({ pw: masterPw }, args || {}));
    try {
      let r = await sb.rpc('login_pin', { input_pin: '0000' });
      check(r.error ? 'bad' : 'ok', r.error ? 'Kid PIN sign-in function is missing or broken (' + r.error.message + ')' : 'Kid PIN sign-in is installed', r.error ? 'Run ALL-IN-ONE.sql in the Supabase SQL Editor.' : '');
      r = await call('admin_list_profiles');
      check(r.error ? 'bad' : 'ok', r.error ? 'Parent tools failed (' + r.error.message + ')' : 'Parent tools work (' + (Array.isArray(r.data) ? r.data.length : 0) + ' profile(s) found)', r.error ? 'Run ALL-IN-ONE.sql.' : '');
      r = await sb.from('media_items').select('id').limit(1);
      check(r.error ? 'bad' : 'ok', r.error ? 'The app cannot read the video list directly (' + r.error.message + ')' : 'Video list can be read directly', r.error ? 'Run setup-fix-visibility.sql.' : '');
      r = await sb.rpc('app_media');
      check(r.error ? 'bad' : 'ok', r.error ? 'Backup video reader is missing' : 'Backup video reader works (' + (Array.isArray(r.data) ? r.data.length : 0) + ' video(s) in your list)', r.error ? 'Run setup-fix-visibility.sql.' : '');
      r = await sb.from('attention_alerts').select('id').limit(1);
      check(r.error ? 'bad' : 'ok', r.error ? 'The app cannot read alerts directly (' + r.error.message + ')' : 'Alerts can be read directly', r.error ? 'Run setup-fix-visibility.sql.' : '');
      r = await sb.rpc('app_latest_alert');
      check(r.error ? 'bad' : 'ok', r.error ? 'Backup alert reader is missing' : 'Backup alert reader works', r.error ? 'Run setup-fix-visibility.sql.' : '');
      r = await call('admin_list_creators');
      check(r.error ? 'bad' : 'ok', r.error ? 'YouTuber list is missing (' + r.error.message + ')' : 'YouTuber list works', r.error ? 'Run setup-creators.sql.' : '');
      r = await call('admin_yt_fetch', { u: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCBR8-60-B28hp2BmDPdntcQ' });
      if (r.error) {
        check('bad', missing(r.error) ? 'YouTube lookup helper is not installed' : 'YouTube lookup could not start (' + r.error.message + ')', missing(r.error) ? 'Run setup-youtube-sql.sql, and switch on pg_net under Database > Extensions.' : 'Switch on pg_net under Database > Extensions, then run setup-youtube-sql.sql.');
      } else {
        const rid = r.data; let res = null;
        for (let i = 0; i < 18 && !res; i++) { await new Promise(x => setTimeout(x, i ? 1200 : 1800)); const q = await call('admin_yt_channel_from', { rid }); if (q.error) { res = { error: q.error.message }; } else if (q.data && q.data.ready) res = q.data; }
        if (!res) check('bad', 'YouTube lookup sent a request but got no answer in 20 seconds', 'Switch on pg_net under Database > Extensions, wait a minute, and run the check again.');
        else if (res.error) check('bad', 'YouTube lookup reached out but was refused: ' + res.error, 'YouTube may be blocking lookups from Supabase. Add creators by pasting individual video links instead, and tell Claude this message.');
        else check('ok', 'YouTube answered, so adding a YouTuber should work');
      }
    } catch (e) { check('bad', 'The check stopped: ' + e.message, 'Reload the page and run it again.'); }
    note.textContent = good === total ? 'All ' + total + ' checks passed.' : good + ' of ' + total + ' checks passed. Do the “Fix” lines above, reload, and run the check again.';
    note.style.color = good === total ? '#5ad19a' : '#ffd27a';
    btn.disabled = false; btn.textContent = 'Run check again';
  };
  const btn = h('button', { class: 'go', onclick: () => run(btn) }, 'Run check');
  quick.parentNode.insertBefore(h('div', { class: 'box', id: 'v5-check' }, h('h3', {}, '🩺 System check'),
    h('small', { style: 'color:#a9c5ca;display:block;margin-bottom:10px' }, 'Tests your real setup in about 20 seconds and tells you what to fix. It does not change or add anything.'), btn, out, note), quick.nextSibling);
}
const _dashboardV4b = dashboard;
dashboard = async function () { await _dashboardV4b(); try { addSelfCheck(); } catch (e) { console.error(e); } };

// =====================================================================
// V6 ADD-ONS (added only): bigger, brighter thumbnails, a picture for videos that have none,
// and "More from this creator" + "More to watch" under every video.
// =====================================================================
(function () {
  const st = document.createElement('style'); st.id = 'v6-style';
  st.textContent = `
.grid{grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:22px}
@media (max-width:560px){.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}}
@media (min-width:1100px){.grid{grid-template-columns:repeat(auto-fill,minmax(310px,1fr))}}
.card{border:1px solid rgba(255,255,255,.14)}
.card .th{filter:saturate(1.15) contrast(1.06) brightness(1.05)}
.card .th::before{content:"";position:absolute;left:0;right:0;bottom:0;height:45%;background:linear-gradient(180deg,transparent,rgba(0,0,0,.5))}
.card .th::after{width:46px;height:46px;font-size:16px;background:rgba(0,0,0,.62);border:2px solid rgba(255,255,255,.85)}
.card .tx div{font-size:1.05em}
.thph{position:absolute;top:0;left:0;right:0;bottom:0;display:grid;place-items:center;font-size:64px;font-weight:800;color:rgba(255,255,255,.95);text-shadow:0 4px 18px rgba(0,0,0,.35)}
.v6-sec{margin-top:26px}
.v6-sec h3{margin:0 0 10px;font-size:20px;font-weight:800}
.v6-row{display:flex;overflow-x:auto;padding:6px 2px 16px;-webkit-overflow-scrolling:touch}
.v6-row .card{flex:0 0 250px;margin-right:14px}
.v6-next{margin-top:18px}
`;
  document.head.append(st);
})();

function thumbFor(x) { return x.thumbnail_url || (ytId(x.video_url) ? 'https://i.ytimg.com/vi/' + ytId(x.video_url) + '/hqdefault.jpg' : ''); }
function decorateThumbs(root) {
  const grads = ['#ff7e5f,#feb47b', '#6a11cb,#2575fc', '#11998e,#38ef7d', '#ee0979,#ff6a00', '#396afc,#2948ff', '#f7971e,#ffd200'];
  (root || document).querySelectorAll('.card').forEach(c => {
    const th = c.querySelector('.th'); if (!th || th.querySelector('.thph')) return;
    if (/url\(/.test(th.getAttribute('style') || '')) return;
    const title = ((c.querySelector('.tx div') || {}).textContent || '?');
    let sum = 0; for (let i = 0; i < title.length; i++) sum += title.charCodeAt(i);
    th.style.backgroundImage = 'linear-gradient(135deg,' + grads[sum % grads.length] + ')';
    th.append(h('span', { class: 'thph' }, title.trim().charAt(0).toUpperCase() || '▶'));
  });
}
const _homeV5 = home;
home = function (filter) { _homeV5(filter); try { decorateThumbs(document.getElementById('app')); } catch (e) {} };

function miniCard(x) {
  const t = thumbFor(x);
  return h('button', { class: 'card', onclick: () => { try { window.__yt && window.__yt.destroy(); } catch (e) {} window.__yt = null; stopTimer(); play(x); } },
    h('div', { class: 'th', style: t ? 'background-image:url("' + t.replace(/"/g, '') + '")' : '' }),
    h('div', { class: 'tx' }, h('div', {}, x.title), h('small', {}, x.creator)));
}
function addMoreFrom(m) {
  const wrap = document.querySelector('#app .wrap'); if (!wrap || document.getElementById('v6-more')) return;
  const list = Array.isArray(media) ? media : [];
  const same = list.filter(x => x.id !== m.id && x.creator === m.creator);
  const other = list.filter(x => x.id !== m.id && x.creator !== m.creator);
  const sec = (title, arr) => arr.length ? h('div', { class: 'v6-sec' }, h('h3', {}, title), h('div', { class: 'v6-row' }, ...arr.slice(0, 15).map(miniCard))) : null;
  const all = list.filter(x => x.creator === m.creator); const i = all.findIndex(x => x.id === m.id);
  const nxt = all.length > 1 ? all[(i + 1) % all.length] : null;
  const box = h('div', { id: 'v6-more' },
    nxt ? h('button', { class: 'go big v6-next', onclick: () => { try { window.__yt && window.__yt.destroy(); } catch (e) {} window.__yt = null; stopTimer(); play(nxt); } }, '▶ Next from ' + m.creator) : null,
    sec('More from ' + m.creator, same), sec('More to watch', other));
  wrap.append(box); decorateThumbs(box);
}
const _playV5 = play;
play = function (m) { const r = _playV5(m); if (!ytId(m.video_url)) addMoreFrom(m); return r; };
const _playYouTubeV5 = playYouTube;
playYouTube = async function (m, yid) { await _playYouTubeV5(m, yid); addMoreFrom(m); };

// =====================================================================
// V7 ADD-ONS (added only): "Add anything" box, podcasts, audiobooks, live streams / news,
// turn a device off or message it, and Unlimited time.
// =====================================================================
const sleepMs = ms => new Promise(r => setTimeout(r, ms));
function loadScriptOnce(src, test) {
  return new Promise((res, rej) => {
    if (test()) return res();
    const s = document.createElement('script'); s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error('Could not load ' + src)); document.head.append(s);
  });
}

// ---------- Add anything: paste a link, the app works out what it is ----------
async function smartAdd(rawInput, type, name, say) {
  const call = async (fn, args) => { const r = await sb.rpc(fn, Object.assign({ pw: masterPw }, args || {})); if (r.error) throw new Error(r.error.message); return r.data; };
  const waitFor = async (fn, args) => {
    for (let i = 0; i < 28; i++) {
      await sleepMs(i ? 1200 : 1500);
      const d = await call(fn, args);
      if (d && d.ready) { if (d.error) throw new Error(d.error); return d; }
    }
    throw new Error('That website took too long to answer. Please try again.');
  };
  const url = String(rawInput || '').trim();
  if (!url) throw new Error('Paste a link first.');
  const today = new Date().toISOString().slice(0, 10);
  const nm = String(name || '').trim();
  const addOne = o => call('admin_add_media', { t: (o.title || 'Untitled').slice(0, 150), c: (o.creator || 'Added by parent').slice(0, 80), cat: o.cat, v: o.video || null, a: o.audio || null, th: null, rd: today, keep: false });
  const guessTitle = u => { try { const last = decodeURIComponent(new URL(u).pathname.split('/').filter(Boolean).pop() || ''); return last.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim() || new URL(u).hostname; } catch (e) { return 'Untitled'; } };
  const yt = ytId(url);
  const isYT = /(^|\/\/)(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(url) || url.startsWith('@') || /^UC[\w-]{22}$/.test(url);

  if (!isYT && !/^https:\/\//i.test(url)) throw new Error('The link must start with https://');
  if (!isYT && (type === 'live' || /\.m3u8(\?|$)/i.test(url))) {
    const t = nm || guessTitle(url); await addOne({ title: t, creator: 'Live', cat: 'live', video: url });
    return 'Added the live stream “' + t + '”. You will find it under 📡 Live & news.';
  }
  if (!isYT && /\.(mp4|m4v|webm|mov)(\?|$)/i.test(url)) { const t = nm || guessTitle(url); await addOne({ title: t, creator: 'My videos', cat: 'clip', video: url }); return 'Added the video “' + t + '”.'; }
  if (!isYT && /\.(mp3|m4a|aac|ogg|wav)(\?|$)/i.test(url)) {
    const cat = type === 'audiobook' ? 'audiobook' : 'podcast'; const t = nm || guessTitle(url);
    await addOne({ title: t, creator: cat === 'audiobook' ? 'My audiobooks' : 'My audio', cat, audio: url }); return 'Added the audio “' + t + '”.';
  }
  const arch = url.match(/archive\.org\/(?:details|download|embed)\/([A-Za-z0-9._-]+)/i);
  if (arch) {
    say('Reading the Internet Archive page…');
    const rid = await call('admin_fetch', { u: 'https://archive.org/metadata/' + arch[1] });
    const d = await waitFor('admin_import_archive', { rid, item: arch[1] });
    return 'Added ' + d.added + (d.kind === 'audio' ? ' chapter(s)' : ' video(s)') + ' from “' + d.name + '” (' + d.total + ' found).';
  }
  if (isYT) {
    if (yt) {
      say('Getting the video’s name…');
      let title = nm, author = '';
      try {
        const rid = await call('admin_fetch', { u: 'https://www.youtube.com/oembed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + yt) + '&format=json' });
        const d = await waitFor('admin_read_json', { rid }); title = title || d.data.title; author = d.data.author_name || '';
      } catch (e) {}
      const cat = (type === 'live' || type === 'news') ? 'live' : type === 'podcast' ? 'podcast' : type === 'audiobook' ? 'audiobook' : 'clip';
      await addOne({ title: title || 'YouTube video', creator: author || 'YouTube', cat, video: 'https://www.youtube.com/watch?v=' + yt });
      return 'Added “' + (title || 'YouTube video') + '”' + (cat === 'live' ? ' under 📡 Live & news.' : '.');
    }
    const d = await importCreator('', url);
    return 'Added ' + d.added + ' new video(s) from ' + d.name + ' (' + d.total + ' found).';
  }
  say('Reading the feed…');
  const rid = await call('admin_fetch', { u: url });
  const looksLikeFeed = /\.(xml|rss)(\?|$)|feed|rss|podcast/i.test(url);
  let d;
  try { d = await waitFor('admin_import_podcast', { rid, cname: nm, curl: url.slice(0, 300) }); }
  catch (e) {
    if (type === 'podcast' || looksLikeFeed) throw e;
    throw new Error('I could not tell what that link is. Pick a type from the menu (Podcast, Audiobook, Live stream, Video) and try again.');
  }
  return 'Added ' + d.added + ' episode(s) from “' + d.name + '” (' + d.total + ' found).';
}

function buildSmartAdd() {
  const url = h('input', { placeholder: 'Paste a link here…', autocomplete: 'off', 'aria-label': 'Link' });
  const nameI = h('input', { placeholder: 'Name (optional)', style: 'max-width:240px' });
  const sel = h('select', { 'aria-label': 'Type', style: 'max-width:230px' }, ...[['auto', '✨ Figure it out'], ['podcast', '🎙 Podcast'], ['audiobook', '📚 Audiobook'], ['live', '📡 Live stream / news'], ['video', '🎬 Video']].map(p => h('option', { value: p[0] }, p[1])));
  const status = h('div', { class: 'ytstatus' });
  const btn = h('button', { class: 'go big', onclick: () => go() }, 'Add');
  async function go() {
    if (!url.value.trim()) { status.className = 'ytstatus bad'; status.textContent = 'Paste a link first.'; return; }
    btn.disabled = true; status.className = 'ytstatus busy'; status.textContent = 'Working…';
    window.__v7busy = (window.__v7busy || 0) + 1;
    try {
      const msg = await smartAdd(url.value, sel.value, nameI.value, m => { status.textContent = m; });
      status.className = 'ytstatus ok'; status.textContent = msg; toast(msg); url.value = ''; nameI.value = '';
      setTimeout(() => { if (document.getElementById('v7-smart') && !window.__v7busy) dashboard(); }, 2200);
    } catch (e) { status.className = 'ytstatus bad'; status.textContent = e.message || 'That did not work.'; }
    window.__v7busy--;
    btn.disabled = false;
  }
  url.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  return h('div', { class: 'box', id: 'v7-smart' }, h('h3', {}, '➕ Add anything'),
    h('small', { style: 'color:#a9c5ca;display:block;margin-bottom:10px' }, 'Paste a YouTube video or channel, a podcast feed, an Internet Archive page (free audiobooks!), a live stream (.m3u8), or a direct video / audio file link.'),
    h('div', { class: 'yt-add' }, url, btn), h('div', { class: 'row', style: 'margin-top:10px;align-items:center' }, sel, nameI), status,
    h('small', { style: 'display:block;margin-top:10px;color:#a9c5ca' }, 'More free storage: upload big files to ', h('a', { href: 'https://archive.org/create', target: '_blank', rel: 'noopener', style: 'color:#ffd27a' }, 'Internet Archive'), ' (public), then paste its page link here.'));
}

// ---------- extra tabs for audiobooks and live streams ----------
function addExtraTabs(filter) {
  const row = document.querySelector('#app .wrap .row'); if (!row) return;
  const list = Array.isArray(media) ? media : [];
  [['audiobook', '📚 Audiobooks'], ['live', '📡 Live & news']].forEach(p => {
    if (document.getElementById('v7-tab-' + p[0]) || !list.some(m => m.category === p[0])) return;
    const b = h('button', { id: 'v7-tab-' + p[0], class: filter === p[0] ? 'go' : '', onclick: () => home(p[0]) }, p[1]); row.append(b);
  });
}
const _homeV7 = home;
home = function (f) { _homeV7(f); try { addExtraTabs(f); } catch (e) {} };

// ---------- playback extras: live streams on any browser, and "pick up where you left off" ----------
function attachPlaybackExtras(m) {
  const v = document.querySelector('#player video') || document.querySelector('video'); if (!v) return;
  if (m.category === 'podcast' || m.category === 'audiobook') {
    const key = 'fs-pos:' + m.id; let saved = 0; try { saved = parseFloat(localStorage.getItem(key)) || 0; } catch (e) {}
    if (saved > 5) v.addEventListener('loadedmetadata', () => { try { v.currentTime = saved; } catch (e) {} }, { once: true });
    let last = 0;
    v.addEventListener('timeupdate', () => { const n = Date.now(); if (n - last > 5000) { last = n; try { localStorage.setItem(key, String(v.currentTime)); } catch (e) {} } });
    v.addEventListener('ended', () => { try { localStorage.removeItem(key); } catch (e) {} });
  }
  const src = m.video_url || '';
  if (/\.m3u8(\?|$)/i.test(src) && !v.canPlayType('application/vnd.apple.mpegurl')) {
    loadScriptOnce('https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js', () => window.Hls).then(() => {
      if (window.Hls && Hls.isSupported()) { const hls = new Hls(); hls.loadSource(src); hls.attachMedia(v); v.__hls = hls; }
    }).catch(() => {});
  }
}
const _playV7 = play;
play = function (m) { const r = _playV7(m); if (!ytId(m.video_url)) { try { attachPlaybackExtras(m); } catch (e) {} } return r; };

// ---------- turn a device off, or message one device ----------
function getDeviceId() {
  let id = null; try { id = localStorage.getItem('fs-device-id'); } catch (e) {}
  if (!id) {
    id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
    try { localStorage.setItem('fs-device-id', id); } catch (e) {}
  }
  return id;
}
function defaultDeviceName() {
  const u = navigator.userAgent || '';
  return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android device' : /Tizen|SMART-TV|webOS|\bTV\b/i.test(u) ? 'TV' : /Windows/.test(u) ? 'Windows computer' : /Mac/.test(u) ? 'Mac' : 'Device';
}
function setLock(locked, message) {
  let ov = document.getElementById('v7-lock');
  if (!locked) { if (ov) ov.remove(); return; }
  document.querySelectorAll('video').forEach(v => { try { v.pause(); } catch (e) {} });
  try { window.__yt && window.__yt.pauseVideo(); } catch (e) {} try { stopTimer(); } catch (e) {}
  if (ov) { ov.querySelector('.lockmsg').textContent = message || 'A parent turned this device off.'; return; }
  const pw = h('input', { type: 'password', placeholder: 'Parent password', style: 'max-width:260px' }); const err = h('div', { class: 'err' });
  const row = h('div', { class: 'row hide', style: 'justify-content:center' }, pw, h('button', { class: 'go', onclick: async () => {
    const r = await sb.rpc('admin_device_lock', { pw: pw.value, did: getDeviceId(), lock_it: false, message: '' });
    if (r.error) { err.textContent = 'That password did not match.'; return; }
    setLock(false);
  } }, 'Turn on'));
  ov = h('div', { class: 'overlay', id: 'v7-lock', style: 'z-index:49;background:#0b1f26' }, h('div', { style: 'font-size:72px' }, '🔒'), h('h1', {}, 'This device is turned off'),
    h('div', { class: 'lockmsg' }, message || 'A parent turned this device off.'),
    h('button', { class: 'mini', onclick: () => row.classList.toggle('hide') }, 'Parent unlock'), row, err);
  document.body.append(ov);
}
async function devicePing() {
  try {
    let seq = 0; try { seq = parseInt(localStorage.getItem('fs-device-seq') || '0', 10) || 0; } catch (e) {}
    const r = await sb.rpc('device_ping', { did: getDeviceId(), dname: defaultDeviceName(), cname: (me && me.name) ? me.name : '', last_seq: seq });
    if (r.error || !r.data) return;
    const d = r.data;
    if (d.msg && d.msg_seq > seq) { try { localStorage.setItem('fs-device-seq', String(d.msg_seq)); } catch (e) {} showAlertOverlay(d.msg, d.msg_speak); }
    setLock(d.locked, d.lock_message);
  } catch (e) {}
}
setInterval(devicePing, 4000); devicePing();

async function buildDevicesBox() {
  const r = await sb.rpc('admin_list_devices', { pw: masterPw });
  if (r.error) return h('div', { class: 'box', id: 'v7-devices' }, h('h3', {}, '📱 Devices'), h('div', { class: 'ytmsg' }, 'Devices are not set up yet. Run the file setup-more.sql in Supabase, then reload this page. (' + r.error.message + ')'));
  const list = Array.isArray(r.data) ? r.data : [];
  const act = async (fn, args, msg) => { const x = await sb.rpc(fn, Object.assign({ pw: masterPw }, args)); if (x.error) { alert(x.error.message); return; } toast(msg); setTimeout(() => { if (document.getElementById('v7-devices')) dashboard(); }, 900); };
  const rows = list.map(d => {
    const msgI = h('input', { placeholder: 'Message to this device…', style: 'min-width:170px;flex:1' });
    const nameI = h('input', { value: d.name, style: 'width:150px', 'aria-label': 'Device name' });
    nameI.addEventListener('change', () => act('admin_device_rename', { did: d.id, new_name: nameI.value }, 'Renamed'));
    const say = lock => { const t = msgI.value.trim(); if (t) act('admin_device_message', { did: d.id, message: t, speak: true, then_lock: lock }, lock ? 'Message sent, then it turns off' : 'Message sent'); };
    return h('div', { class: 'box', style: 'background:rgba(255,255,255,.04)' },
      h('div', { style: 'display:flex;gap:10px;align-items:center;flex-wrap:wrap' }, h('span', { style: 'font-size:18px' }, d.online ? '🟢' : '⚪'), nameI,
        h('small', { style: 'color:#a9c5ca' }, (d.child_name ? 'Signed in: ' + d.child_name + ' · ' : '') + (d.online ? 'online now' : 'offline') + (d.locked ? ' · 🔒 turned off' : ''))),
      h('div', { class: 'row', style: 'margin-top:8px;align-items:center' },
        d.locked ? h('button', { class: 'mini go', onclick: () => act('admin_device_lock', { did: d.id, lock_it: false, message: '' }, 'Turned on') }, '⏻ Turn on')
                 : h('button', { class: 'mini bad', onclick: () => act('admin_device_lock', { did: d.id, lock_it: true, message: '' }, 'Turned off') }, '⏻ Turn off'),
        msgI, h('button', { class: 'mini', onclick: () => say(false) }, 'Send'), h('button', { class: 'mini bad', onclick: () => say(true) }, 'Send, then turn off'),
        h('button', { class: 'mini', onclick: () => confirm('Forget ' + d.name + '? It will show up again the next time the app opens on it.') && act('admin_device_forget', { did: d.id }, 'Forgotten') }, 'Forget')));
  });
  return h('div', { class: 'box', id: 'v7-devices' }, h('h3', {}, '📱 Devices'),
    h('small', { style: 'color:#a9c5ca;display:block;margin-bottom:10px' }, 'Each phone, tablet, computer or TV shows up here after the app is opened on it. “Turn off” locks the app on that device until you turn it on (or enter the parent password on it). Clearing a browser’s data gives it a new identity, so this stops casual use, not a determined child.'),
    h('div', { class: 'row' }, h('button', { class: 'mini bad', onclick: () => confirm('Turn off the app on ALL devices?') && act('admin_device_lock', { did: null, lock_it: true, message: '' }, 'All devices turned off') }, '⏻ Turn off all'),
      h('button', { class: 'mini go', onclick: () => act('admin_device_lock', { did: null, lock_it: false, message: '' }, 'All devices turned on') }, '⏻ Turn on all')),
    ...(rows.length ? rows : [h('small', { style: 'color:#a9c5ca' }, 'No devices yet.')]));
}

// ---------- unlimited time ----------
function addUnlimitedButtons(profs) {
  const pb = [...document.querySelectorAll('#app .wrap .box')].find(b => ((b.querySelector('h3') || {}).textContent || '') === 'Profiles and codes'); if (!pb) return;
  const cards = [...pb.querySelectorAll('.box')];
  const go = async (fn, args, msg) => { const x = await sb.rpc(fn, Object.assign({ pw: masterPw }, args)); if (x.error) { alert(x.error.message); return; } toast(msg); dashboard(); };
  profs.forEach((p, i) => {
    const c = cards[i]; if (!c || c.querySelector('.v7-unl')) return;
    const always = p.weekday_limit_minutes >= 9000, today = (p.bonus_minutes_today || 0) >= 9000;
    c.append(h('div', { class: 'row v7-unl', style: 'margin-top:4px' },
      h('button', { class: 'mini ' + (always ? 'go' : ''), onclick: () => go('admin_set_unlimited', { pid: p.id, on_: !always }, always ? 'Limits are back' : p.name + ' now has unlimited time') }, always ? '♾ Unlimited is ON (tap to restore limits)' : '♾ Unlimited always'),
      h('button', { class: 'mini ' + (today ? 'go' : ''), onclick: () => go('admin_bonus', { pid: p.id, mins: today ? -9999 : 9999 }, today ? 'Unlimited today ended' : p.name + ' has unlimited time today') }, today ? '♾ Unlimited today is ON (tap to end)' : '♾ Unlimited today')));
  });
}

async function decorateV7() {
  const wrap = document.querySelector('#app .wrap'); if (!wrap || document.getElementById('v7-smart')) return;
  const first = wrap.querySelector('.box');
  const smart = buildSmartAdd(); if (first) wrap.insertBefore(smart, first); else wrap.append(smart);
  try { const dev = await buildDevicesBox(); wrap.insertBefore(dev, smart.nextSibling); } catch (e) { console.error(e); }
  try { const pr = await sb.rpc('admin_list_profiles', { pw: masterPw }); addUnlimitedButtons(Array.isArray(pr.data) ? pr.data : []); } catch (e) { console.error(e); }
}
const _dashboardV7 = dashboard;
dashboard = async function () { await _dashboardV7(); try { await decorateV7(); } catch (e) { console.error(e); } };

// =====================================================================
// V8 ADD-ONS (added only): a more distinctive look with themes and shelves, creator browsing
// and organizing, and Apple Podcasts (find a show by name or paste an Apple link).
// =====================================================================
const THEMES = ['galaxy', 'sunset', 'forest', 'ocean'];
function applyTheme(t) { document.documentElement.setAttribute('data-theme', t); try { localStorage.setItem('fs-theme', t); } catch (e) {} }
(function () {
  let t = 'galaxy'; try { t = localStorage.getItem('fs-theme') || 'galaxy'; } catch (e) {}
  applyTheme(THEMES.indexOf(t) >= 0 ? t : 'galaxy');
  const lk = document.createElement('link'); lk.rel = 'stylesheet'; lk.href = 'https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&display=swap'; document.head.append(lk);
  const st = document.createElement('style'); st.id = 'v8-style';
  st.textContent = `
html[data-theme="galaxy"]{--bg1:#120a2a;--bg2:#3a1c78;--bg3:#0e3b5f;--accent:#ff4fa3;--accent2:#35e0c2;--card:#241448;--line:rgba(255,255,255,.18);--ink2:#1b0a2e}
html[data-theme="sunset"]{--bg1:#2a0e1c;--bg2:#7a2146;--bg3:#8a4b12;--accent:#ffb347;--accent2:#ff6f61;--card:#3a1427;--line:rgba(255,255,255,.18);--ink2:#2a0e1c}
html[data-theme="forest"]{--bg1:#06201a;--bg2:#0f5a3c;--bg3:#1b3b5a;--accent:#a3e635;--accent2:#fbbf24;--card:#0d3326;--line:rgba(255,255,255,.18);--ink2:#06201a}
html[data-theme="ocean"]{--bg1:#0f2830;--bg2:#1f4e5d;--bg3:#2b3f66;--accent:#f6b93b;--accent2:#5ad19a;--card:#194150;--line:rgba(255,255,255,.14);--ink2:#2a1d00}
html{background:var(--bg1)}
body{background:radial-gradient(1000px 520px at 0% -10%,var(--bg2) 0%,transparent 60%),radial-gradient(900px 520px at 100% 0%,var(--bg3) 0%,transparent 55%),var(--bg1);background-attachment:fixed}
body,button,input,select{font-family:Fredoka,ui-rounded,"SF Pro Rounded","Segoe UI",system-ui,sans-serif}
.bar{background:linear-gradient(180deg,var(--bg1),rgba(0,0,0,.25));border-bottom:2px solid var(--line)}
.bar h2{font-size:28px;margin:0;background:linear-gradient(90deg,var(--accent),var(--accent2));-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:var(--accent)}
.bar h2::before{content:"\\25B6";display:inline-block;margin-right:10px;width:36px;height:36px;line-height:36px;text-align:center;border-radius:12px;background:linear-gradient(135deg,var(--accent),var(--accent2));-webkit-text-fill-color:var(--ink2);color:var(--ink2);font-size:15px;vertical-align:middle}
button{border-radius:999px}
button.go{background:linear-gradient(90deg,var(--accent),var(--accent2));color:var(--ink2);box-shadow:0 8px 22px rgba(0,0,0,.28)}
button.go:hover{background:linear-gradient(90deg,var(--accent),var(--accent2));filter:brightness(1.08)}
.row>button{padding:11px 20px}
.card{background:var(--card);border:2px solid var(--line);border-radius:26px}
.card:hover,.card:focus{border-color:var(--accent);transform:translateY(-6px) rotate(-.5deg);box-shadow:0 22px 40px rgba(0,0,0,.5)}
.card .th::after{background:linear-gradient(135deg,var(--accent),var(--accent2));color:var(--ink2);border:0}
.box{border:2px solid var(--line);border-radius:26px}
.box h3{font-family:Fredoka,inherit}
.pin h1{background:linear-gradient(90deg,var(--accent),var(--accent2));-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:var(--accent)}
.keys{max-width:300px;margin:0 auto}
.keys button{border-radius:50%;padding:0;aspect-ratio:1/1;font-size:28px;background:rgba(255,255,255,.1);border:2px solid var(--line)}
.keys button:hover{background:linear-gradient(135deg,var(--accent),var(--accent2));color:var(--ink2)}
.dots i.on{background:var(--accent);border-color:var(--accent);box-shadow:0 0 16px var(--accent)}
.pill{border:2px solid var(--line)}
.v8-shelf{margin:28px 0}
.v8-shelf h3{display:flex;align-items:center;gap:12px;margin:0 0 10px;font-size:22px;font-weight:700}
.v8-shelf h3::after{content:"";flex:1;height:4px;border-radius:4px;background:linear-gradient(90deg,var(--accent),transparent)}
.v8-b h3::after,.v8-d h3::after{background:linear-gradient(90deg,var(--accent2),transparent)}
.v8-shelf .v6-row .card{flex:0 0 270px}
.v8-gridbtn{margin:8px 0 20px}
.v8-pod{display:flex;gap:12px;align-items:center;padding:10px 0;border-top:1px solid var(--line)}
.v8-pod img{width:56px;height:56px;border-radius:12px;object-fit:cover;background:var(--card)}
.v8-pod .t{flex:1}
`;
  document.head.append(st);
})();
function cycleTheme() { const cur = document.documentElement.getAttribute('data-theme'); const nx = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length]; applyTheme(nx); toast('Colors: ' + nx); }
function addThemeButton() { const row = document.querySelector('#app .bar .row'); if (row && !document.getElementById('v8-theme')) row.prepend(h('button', { id: 'v8-theme', class: 'mini', title: 'Change colors', onclick: cycleTheme }, '🎨')); }

// ---------- creators: group videos by creator ----------
function creatorGroups() {
  const list = Array.isArray(media) ? media : []; const map = {}; const order = [];
  list.forEach(m => { const k = m.creator || 'Other'; if (!map[k]) { map[k] = []; order.push(k); } map[k].push(m); });
  return order.map(k => ({ name: k, items: map[k] }));
}
function creatorCard(g) {
  const first = g.items.find(x => thumbFor(x)) || g.items[0]; const t = thumbFor(first);
  return h('button', { class: 'card', onclick: () => showCreatorVideos(g.name) },
    h('div', { class: 'th', style: t ? 'background-image:url("' + t.replace(/"/g, '') + '")' : '' }),
    h('div', { class: 'tx' }, h('div', {}, g.name), h('small', {}, g.items.length + ' video' + (g.items.length === 1 ? '' : 's'))));
}
function showCreatorsView() {
  if (!me) return;
  show(h('div', { class: 'wrap' }, topbar('Creators'), h('div', { class: 'row' }, h('button', { onclick: () => home() }, '← Everything')), h('div', { class: 'grid' }, ...creatorGroups().map(creatorCard))));
  decorateThumbs(document.getElementById('app')); addThemeButton();
}
function showCreatorVideos(name) {
  if (!me) return;
  const g = creatorGroups().find(x => x.name === name) || { name, items: [] };
  show(h('div', { class: 'wrap' }, topbar(name), h('div', { class: 'row' }, h('button', { onclick: () => showCreatorsView() }, '← All creators'),
    g.items[0] ? h('button', { class: 'go', onclick: () => play(g.items[0]) }, '▶ Play newest') : ''), h('div', { class: 'grid' }, ...g.items.map(miniCard))));
  decorateThumbs(document.getElementById('app')); addThemeButton();
}

// ---------- kid home: shelves + creators tab + theme button ----------
function renderShelves(filter) {
  if (window.__gridMode || (filter && filter !== 'all')) return;
  const wrap = document.querySelector('#app .wrap'); const grid = wrap && wrap.querySelector('.grid');
  if (!wrap || !grid || wrap.querySelector('#v8-shelves')) return;
  const list = Array.isArray(media) ? media : []; if (!list.length) return;
  const shelf = (title, arr, tone) => arr.length ? h('div', { class: 'v8-shelf v8-' + tone }, h('h3', {}, title), h('div', { class: 'v6-row' }, ...arr.slice(0, 14).map(miniCard))) : null;
  const by = c => list.filter(m => m.category === c);
  const groups = creatorGroups().filter(g => g.items.length >= 2).sort((a, b) => b.items.length - a.items.length).slice(0, 4);
  const tones = ['a', 'b', 'c', 'd'];
  const box = h('div', { id: 'v8-shelves' }, shelf('✨ Newest', list.slice(0, 12), 'a'), shelf('🎙 Podcasts', by('podcast'), 'b'), shelf('📚 Audiobooks', by('audiobook'), 'c'), shelf('📡 Live & news', by('live'), 'd'),
    ...groups.map((g, i) => shelf('More from ' + g.name, g.items, tones[i % 4])),
    h('button', { class: 'v8-gridbtn', onclick: () => { window.__gridMode = true; home(); } }, '▦ Show everything as a grid'));
  grid.classList.add('hide'); grid.parentNode.insertBefore(box, grid); decorateThumbs(box);
}
function addCreatorsTab(filter) {
  const row = document.querySelector('#app .wrap .row'); if (!row) return;
  if (!document.getElementById('v8-tab-creators') && creatorGroups().length >= 2) row.append(h('button', { id: 'v8-tab-creators', onclick: () => showCreatorsView() }, '👥 Creators'));
  if (window.__gridMode && (!filter || filter === 'all') && !document.getElementById('v8-shelfbtn')) row.append(h('button', { id: 'v8-shelfbtn', class: 'go', onclick: () => { window.__gridMode = false; home(); } }, '▤ Shelves'));
}
const _homeV8 = home;
home = function (f) { _homeV8(f); try { renderShelves(f); addCreatorsTab(f); addThemeButton(); } catch (e) { console.error(e); } };

// ---------- parent: organize creators ----------
function buildCreatorsManager() {
  const groups = creatorGroups();
  const act = async (fn, args, msg) => { const x = await sb.rpc(fn, Object.assign({ pw: masterPw }, args)); if (x.error) { alert(x.error.message); return; } toast(msg); await loadMedia(); dashboard(); };
  const rows = groups.map(g => {
    const nameI = h('input', { value: g.name, style: 'min-width:160px;flex:1', 'aria-label': 'Creator name' });
    return h('div', { class: 'row', style: 'align-items:center;margin-bottom:6px' }, nameI, h('small', { style: 'color:#a9c5ca;min-width:80px' }, g.items.length + ' video(s)'),
      h('button', { class: 'mini', onclick: () => { const v = nameI.value.trim(); if (v && v !== g.name) act('admin_rename_creator', { old_name: g.name, new_name: v }, 'Renamed. Creators with the same name are now merged.'); } }, 'Rename / merge'),
      h('button', { class: 'mini bad', onclick: () => confirm('Remove ALL ' + g.items.length + ' video(s) from ' + g.name + '?') && act('admin_remove_creator_videos', { creator_name: g.name }, 'Removed') }, 'Remove all'));
  });
  return h('div', { class: 'box', id: 'v8-creators' }, h('h3', {}, '👥 Organize creators'),
    h('small', { style: 'color:#a9c5ca;display:block;margin-bottom:10px' }, 'Change a name to fix it. Give two creators the same name to merge them into one.'),
    ...(rows.length ? rows : [h('small', { style: 'color:#a9c5ca' }, 'No videos yet.')]));
}

// ---------- Apple Podcasts: paste an Apple link, or search by name ----------
const v8call = async (fn, args) => { const r = await sb.rpc(fn, Object.assign({ pw: masterPw }, args || {})); if (r.error) throw new Error(r.error.message); return r.data; };
const v8wait = async (fn, args) => {
  for (let i = 0; i < 25; i++) { await sleepMs(i ? 1200 : 1500); const d = await v8call(fn, args); if (d && d.ready) { if (d.error) throw new Error(d.error); return d; } }
  throw new Error('Apple took too long to answer. Please try again.');
};
const _smartAddV7 = smartAdd;
smartAdd = async function (raw, type, name, say) {
  const apple = String(raw || '').match(/(?:podcasts|itunes)\.apple\.com\/[^?#\s]*?\/id(\d{4,})/i);
  if (apple) {
    say('Looking the podcast up in Apple Podcasts…');
    const rid = await v8call('admin_fetch', { u: 'https://itunes.apple.com/lookup?id=' + apple[1] + '&entity=podcast' });
    const d = await v8wait('admin_read_json', { rid });
    const r0 = d.data && d.data.results && d.data.results[0];
    if (!r0 || !r0.feedUrl) throw new Error('Apple has no public feed for that podcast. It may be Apple-only or paid, which cannot be added.');
    return _smartAddV7(r0.feedUrl, 'podcast', name || r0.collectionName || '', say);
  }
  return _smartAddV7(raw, type, name, say);
};
function buildPodcastSearch() {
  const q = h('input', { placeholder: 'Search Apple Podcasts by name…', autocomplete: 'off', 'aria-label': 'Search podcasts' });
  const status = h('div', { class: 'ytstatus' }); const out = h('div', {});
  const go = async () => {
    const term = q.value.trim(); if (!term) { status.className = 'ytstatus bad'; status.textContent = 'Type a podcast name first.'; return; }
    status.className = 'ytstatus busy'; status.textContent = 'Searching…'; out.replaceChildren(); window.__v7busy = (window.__v7busy || 0) + 1;
    try {
      const rid = await v8call('admin_fetch', { u: 'https://itunes.apple.com/search?media=podcast&entity=podcast&limit=8&term=' + encodeURIComponent(term) });
      const d = await v8wait('admin_read_json', { rid }); const res = ((d.data && d.data.results) || []);
      status.className = 'ytstatus ok'; status.textContent = res.length ? 'Pick one to add its newest episodes:' : 'Nothing found. Try another name.';
      res.forEach(r => out.append(h('div', { class: 'v8-pod' }, h('img', { src: r.artworkUrl100 || '', alt: '' }),
        h('div', { class: 't' }, h('div', { style: 'font-weight:700' }, r.collectionName), h('small', { style: 'color:#a9c5ca' }, (r.artistName || '') + (r.trackCount ? ' · ' + r.trackCount + ' episodes' : ''))),
        r.feedUrl ? h('button', { class: 'go mini', onclick: async (ev) => { const b = ev.target; b.disabled = true; b.textContent = 'Adding…';
          try { const m = await smartAdd(r.feedUrl, 'podcast', r.collectionName, x => { status.textContent = x; }); status.className = 'ytstatus ok'; status.textContent = m; toast(m); b.textContent = 'Added ✓'; }
          catch (e) { status.className = 'ytstatus bad'; status.textContent = e.message; b.disabled = false; b.textContent = 'Add'; } } }, 'Add')
               : h('small', { style: 'color:#ffd27a' }, 'Apple-only'))));
    } catch (e) { status.className = 'ytstatus bad'; status.textContent = e.message; }
    window.__v7busy--;
  };
  q.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  return h('div', { id: 'v8-podsearch', style: 'margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,.1)' },
    h('div', { style: 'font-weight:700;margin-bottom:8px' }, '🔎 Find a podcast (Apple Podcasts)'), h('div', { class: 'yt-add' }, q, h('button', { class: 'go', onclick: go }, 'Search')), status, out,
    h('small', { style: 'display:block;margin-top:8px;color:#a9c5ca' }, 'You can also paste an Apple Podcasts link into “Add anything” above. Apple-only and paid shows cannot be added.'));
}
const _buildSmartAddV7 = buildSmartAdd;
buildSmartAdd = function () { const box = _buildSmartAddV7(); box.append(buildPodcastSearch()); return box; };

const _dashboardV8 = dashboard;
dashboard = async function () {
  await _dashboardV8();
  try {
    addThemeButton();
    const wrap = document.querySelector('#app .wrap'); if (!wrap || document.getElementById('v8-creators')) return;
    const mediaBox = [...wrap.querySelectorAll('.box')].find(b => ((b.querySelector('h3') || {}).textContent || '') === 'Media');
    const box = buildCreatorsManager(); if (mediaBox) wrap.insertBefore(box, mediaBox); else wrap.append(box);
  } catch (e) { console.error(e); }
};
