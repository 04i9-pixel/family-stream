// ===== CONFIG: fill these three in =====
const SUPABASE_URL = 'https://lhsqnnieilouudduhfun.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR-ANON-KEY';
const NTFY_TOPIC = 'your-random-private-topic';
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
function show(...nodes) { $app.replaceChildren(...nodes); window.scrollTo(0, 0); }
const isWeekend = () => [0, 6].includes(new Date().getDay());
const limitFor = p => (isWeekend() ? p.weekend_limit_minutes : p.weekday_limit_minutes) + p.bonus_minutes_today;
const remaining = p => Math.max(0, limitFor(p) - p.minutes_watched_today);
const fmtMin = m => m >= 9000 ? 'Unlimited' : m + ' min';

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
      h('div', { class: 'th', style: m.thumbnail_url ? `background-image:url("${m.thumbnail_url.replace(/"/g, '')}")` : '' }),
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

function playLive() {
  if (!me.is_parent && remaining(me) <= 0) return timesUp();
  const pool = media.filter(m => m.include_in_live_tv && m.video_url);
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
    const { error } = await sb.from('creator_requests').insert({ requested_by_profile_id: me.id, creator_name: name.value.trim(), channel_or_video_url: url.value.trim() || null, reason: why.value.trim() || null });
    if (error) { msg.textContent = 'Could not send. Try again.'; send.disabled = false; return; }
    fetch('https://ntfy.sh/' + encodeURIComponent(NTFY_TOPIC), { method: 'POST', headers: { Title: 'New creator request' }, body: `${me.name} asked for ${name.value.trim()}` }).catch(() => {});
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

async function dashboard() {
  const rpc = async (fn, a = {}) => { const r = await sb.rpc(fn, { pw: masterPw, ...a }); if (r.error) throw r.error; return r.data; };
  const run = (fn, a, after) => async () => { try { await rpc(fn, a); after ? after() : dashboard(); } catch (e) { alert(e.message); } };
  let profs, reqs;
  try { [profs, reqs] = await Promise.all([rpc('admin_list_profiles'), rpc('admin_list_requests')]); await loadMedia(); }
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
    h('td', {}, ...['approved', 'denied'].map(st => h('button', { class: 'mini', onclick: run('admin_set_request', { rid: r.id, status: st }) }, st === 'approved' ? '✓' : '✗')))))) : h('small', {}, 'No requests yet.'));

  const f = {};
  ['title', 'creator', 'video_url', 'audio_url', 'thumbnail_url'].forEach(k => f[k] = h('input', { placeholder: k.replace('_', ' ') + (k.includes('url') ? ' (https://…)' : '') }));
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

  show(h('div', { class: 'wrap' }, topbar('Parent dashboard'), h('div', { class: 'row' }, h('button', { onclick: () => home() }, '← Back to videos')), profBox, addBox, alertBox, reqBox, mediaBox, cleanBox, mpBox));
}

// ---------- attention grabber ----------
function listenForAlerts() {
  leaveChannel();
  channel = sb.channel('alerts').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'attention_alerts' }, ({ new: a }) => {
    if (!a.is_active || me.is_parent) return;
    if (a.target_profile_id && a.target_profile_id !== me.id) return;
    if (a.stop_playback) document.querySelectorAll('video').forEach(v => v.pause());
    const ov = h('div', { class: 'overlay alert', role: 'alertdialog' }, h('h1', {}, a.message), h('button', { class: 'go', style: 'font-size:22px', onclick: () => { speechSynthesis.cancel(); ov.remove(); } }, 'Got it'));
    document.body.append(ov);
    if (a.speak_aloud && 'speechSynthesis' in window) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(a.message)); }
  }).subscribe();
}
function leaveChannel() { if (channel) { sb.removeChannel(channel); channel = null; } }

loginScreen();
