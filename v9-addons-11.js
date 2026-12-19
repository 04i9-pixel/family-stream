// v9-addons.js  (ADD-ONLY)
// Loads after app.js. It does not change any line of app.js. It adds:
//  1. Kids can ask for a YouTuber, a playlist or show, a topic, or bonus minutes
//  2. A "Times up" screen button to ask for bonus minutes
//  3. Watch history (which child, video, device, how long, when) kept forever
//  4. Bedtime lock screen that greets the child by name ("Goodnight, Lincoln!")
//  5. Parent dashboard: Today at a glance, new requests with bonus minutes you choose,
//     Bedtime settings per child, and Watch history
(function () {
  'use strict';
  // Safe mode: open the app with ?safe=1 on the end of the address to run WITHOUT these add-ons.
  if (/[?&]safe=1/.test(location.search)) return;
  try {

  var _rpc = sb.rpc.bind(sb);
  var TZ = 'America/Chicago';

  // ---------- small helpers ----------
  // Per-feature switches: add ?nohistory=1 (or norequests, nobedtime, nodevices, nofind, nofold, nodashboard) to the address.
  function off(n) { return new RegExp('[?&]no' + n + '=1').test(location.search); }
  // Runs one feature on its own: if it fails, only that feature is skipped and the app and every other feature carry on.
  function guard(name, fn) {
    if (off(name)) return;
    try { fn(); } catch (e) { console.error('v9 feature "' + name + '" skipped (app runs as before):', e); }
  }
  function chiDate() { try { return new Date().toLocaleDateString('en-CA', { timeZone: TZ }); } catch (e) { return new Date().toISOString().slice(0, 10); } }
  function chiHM() {
    try { return new Date().toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); }
    catch (e) { var d = new Date(); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  }
  function chiWhen(iso) {
    try { return new Date(iso).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
    catch (e) { return String(iso || ''); }
  }
  function hm(t) { return t ? String(t).slice(0, 5) : ''; }
  function inWindow(now, s, e) {
    if (!s || !e || s === e) return false;
    return s < e ? (now >= s && now < e) : (now >= s || now < e);
  }
  function pauseEverything() {
    try { document.querySelectorAll('video').forEach(function (v) { try { v.pause(); } catch (x) {} }); } catch (x) {}
    try { window.__yt && window.__yt.pauseVideo(); } catch (x) {}
    try { var ba = document.getElementById('v9-bgaudio'); if (ba) ba.pause(); } catch (x) {}
    try { stopTimer(); } catch (x) {}
  }

  function isKidNow() { try { return !!(me && !me.is_parent && sessionPin); } catch (e) { return false; } }
  // Limit for today: a special date wins, then that weekday's limit, then the normal weekday/weekend limit. "Unlimited" is left alone.
  function effLimit(p) {
    var base = isWeekend() ? p.weekend_limit_minutes : p.weekday_limit_minutes;
    if (base >= 9000) return base;
    var ov = p.limit_overrides || {}, dl = p.day_limits || {}, d = chiDate();
    if (typeof ov[d] === 'number') return ov[d];
    var dow = new Date(d + 'T12:00:00').getDay();
    if (typeof dl[dow] === 'number') return dl[dow];
    return base;
  }

  // ---------- 0. parents' request list: old box keeps showing only YouTuber requests ----------
  guard('listfix', function () {
  // (so the existing ✓ button never approves a bonus request without giving minutes)
  sb.rpc = function (fn, args) {
    if (fn === 'admin_list_requests') {
      return Promise.resolve(_rpc('admin_list_requests_v2', args)).then(function (r) {
        if (r && r.error) return _rpc('admin_list_requests', args);
        return Object.assign({}, r, { data: (r.data || []).filter(function (x) { return x.kind === 'creator'; }) });
      });
    }
    return _rpc(fn, args);
  };
  });

  // ---------- 1. kids: ask for a YouTuber / playlist or show / topic / bonus minutes ----------
  guard('requests', function () {
  var _req = requestScreen;
  requestScreen = function () {
    _req();
    try {
      var box = document.querySelector('#app .box'); if (!box) return;
      var ins = box.querySelectorAll('input'), name = ins[0], url = ins[1], why = ins[2];
      var oldSend = box.querySelector('button.go'), msg = box.querySelector('.err');
      var title = document.querySelector('#app .bar h2');
      var kinds = [['creator', 'YouTuber'], ['playlist', 'Playlist or show'], ['topic', 'Topic'], ['bonus', 'Bonus minutes']];
      var cfg = {
        creator: { t: 'Request a YouTuber', n: 'Creator name', u: 'Channel or video link (optional)', w: 'Why do you like them? (optional)' },
        playlist: { t: 'Ask for a playlist or show', n: 'Name of the playlist or show', u: 'Link (optional)', w: 'Why do you want it? (optional)' },
        topic: { t: 'Ask for a topic', n: 'Topic (like dinosaurs or trains)', u: '', w: 'Anything else? (optional)' },
        bonus: { t: 'Ask for bonus minutes', n: '', u: '', w: 'Why do you want more time? (optional)' }
      };
      var kind = 'creator';
      var chips = h('div', { class: 'row' });
      var apply = function (k) {
        kind = k; var c = cfg[k];
        if (title) title.textContent = c.t;
        name.placeholder = c.n; url.placeholder = c.u; why.placeholder = c.w;
        name.style.display = c.n ? '' : 'none'; url.style.display = c.u ? '' : 'none';
        Array.prototype.forEach.call(chips.children, function (b) { b.classList.toggle('go', b.getAttribute('data-k') === k); });
        if (msg) msg.textContent = '';
      };
      kinds.forEach(function (p) { chips.append(h('button', { class: 'mini', 'data-k': p[0], onclick: function () { apply(p[0]); } }, p[1])); });
      var send = h('button', { class: 'go', onclick: async function () {
        if (kind !== 'bonus' && !name.value.trim()) { msg.textContent = 'Add a name first.'; return; }
        send.disabled = true;
        var r = await _rpc('submit_request_v2', { input_pin: sessionPin, k: kind, cname: name.value.trim(), curl: url.value.trim(), why: why.value.trim() });
        if (r.error) { msg.textContent = sessionPin ? (r.error.message || 'Could not send. Try again.') : 'Sign in with a child PIN to send a request.'; send.disabled = false; return; }
        show(h('div', { class: 'wrap pin' }, h('h1', {}, 'Request sent'),
          h('p', {}, kind === 'bonus' ? 'A parent will decide about bonus minutes.' : 'A parent will take a look.'),
          h('button', { class: 'go', onclick: function () { home(); } }, 'Back to videos')));
      } }, 'Send request');
      oldSend.replaceWith(send);
      box.prepend(chips);
      apply('creator');
    } catch (e) { console.error(e); }
  };
  });

  // ---------- 2. "That's all for today" screen: ask for bonus minutes ----------
  guard('bonusbutton', function () {
  var _tu = timesUp;
  timesUp = function () {
    _tu();
    try {
      var w = document.querySelector('#app .wrap'); if (!w || !sessionPin) return;
      var b = h('button', { style: 'margin-top:12px', onclick: async function () {
        b.disabled = true;
        var r = await _rpc('submit_request_v2', { input_pin: sessionPin, k: 'bonus', cname: '', curl: '', why: '' });
        b.textContent = r.error ? 'Could not send. Try again.' : 'Asked! A parent will decide.';
        if (r.error) b.disabled = false;
      } }, 'Ask for bonus minutes');
      w.append(h('div', {}, b));
    } catch (e) { console.error(e); }
  };
  });

  // ---------- 3. watch history (kept forever) ----------
  guard('history', function () {
  var logSess = null;
  function isPlaying() {
    var v = document.querySelector('#app video');
    if (v && !v.paused && !v.ended) return true;
    try { if (window.__yt && window.__yt.getPlayerState && window.__yt.getPlayerState() === 1) return true; } catch (e) {}
    return false;
  }
  function flushLog(s) {
    s = s || logSess;
    if (s && s.wid && s.secs > s.sent) { s.sent = s.secs; Promise.resolve(_rpc('log_watch_seconds', { pid: s.pid, wid: s.wid, secs: s.secs })).catch(function () {}); }
  }
  function endLog() { if (!logSess) return; flushLog(); clearInterval(logSess.tick); logSess = null; }
  async function beginLog(title, creator) {
    try {
      if (!me || me.is_parent || !me.id) return;
      if (logSess && logSess.title === title && Date.now() - logSess.t0 < 4000) return;
      endLog();
      var s = { wid: null, secs: 0, sent: 0, pid: me.id, title: title, t0: Date.now(), gone: 0, ticks: 0, tick: null };
      logSess = s;
      s.tick = setInterval(function () {
        if (!document.querySelector('#app video, #app iframe')) { s.gone++; if (s.gone >= 2) { flushLog(s); clearInterval(s.tick); if (logSess === s) logSess = null; } return; }
        s.gone = 0;
        if (isPlaying()) s.secs += 5;
        s.ticks++; if (s.ticks % 6 === 0) flushLog(s);
      }, 5000);
      var r = await _rpc('log_watch_v2', { pid: s.pid, title: title || '', creator: creator || '', did: getDeviceId(), dname: defaultDeviceName() });
      s.wid = r && r.data ? r.data : null;
    } catch (e) { console.error(e); }
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) flushLog(); });
  window.addEventListener('pagehide', function () { flushLog(); });

  var _play = play;
  play = function (m) { var r = _play(m); try { if (!ytId(m.video_url) && document.querySelector('#app video')) beginLog(m.title, m.creator); } catch (e) {} return r; };
  var _pyt = playYouTube;
  playYouTube = async function (m, yid) { await _pyt(m, yid); try { beginLog(m.title, m.creator); } catch (e) {} };
  var _live = playLive;
  playLive = function () { var r = _live(); try { if (document.querySelector('#app video')) beginLog('Live TV', ''); } catch (e) {} return r; };
  });

  // ---------- 4. bedtime lock screen ----------
  guard('bedtime', function () {
  function checkBedtime() {
    var ov = document.getElementById('v9-bed');
    var active = false;
    try {
      active = !!(me && !me.is_parent && sessionPin && !me.bedtime_override && inWindow(chiHM(), hm(me.quiet_start), hm(me.quiet_end)));
    } catch (e) {}
    if (!active) { if (ov) ov.remove(); return; }
    pauseEverything();
    if (ov) return;
    var pw = h('input', { type: 'password', placeholder: 'Parent password', style: 'max-width:260px' }), err = h('div', { class: 'err' });
    var row = h('div', { class: 'row hide', style: 'justify-content:center' }, pw, h('button', { class: 'go', onclick: async function () {
      var r = await _rpc('admin_set_bedtime_override', { pw: pw.value, pid: me.id, on_: true });
      if (r.error) { err.textContent = 'That password did not match.'; return; }
      me = Object.assign({}, me, { bedtime_override: true }); checkBedtime();
    } }, 'Allow'));
    ov = h('div', { class: 'overlay', id: 'v9-bed', style: 'z-index:60;background:#0b1f26' },
      h('div', { style: 'font-size:72px' }, '🌙'),
      h('h1', {}, 'Goodnight, ' + (me.name || 'friend') + '!'),
      h('div', {}, 'It’s bedtime. See you tomorrow!'),
      h('button', { class: 'mini', onclick: function () { row.classList.toggle('hide'); } }, 'Parent'), row, err);
    document.body.append(ov);
  }
  var bedTicks = 0;
  setInterval(async function () {
    try {
      bedTicks++;
      if (me && !me.is_parent && sessionPin && bedTicks % 3 === 0) await refreshMe();
      checkBedtime();
    } catch (e) {}
  }, 20000);
  var _homeV9 = home;
  home = function (f) { _homeV9(f); try { checkBedtime(); } catch (e) {} };
  });

  // ---------- 5. parent dashboard additions ----------
  guard('dashboard', function () {
  var _dash = dashboard;
  dashboard = async function () { await _dash(); try { await decorateV9(); } catch (e) { console.error(e); } };

  async function decorateV9() {
    var wrap = document.querySelector('#app .wrap'); if (!wrap || document.getElementById('v9-glance')) return;
    var call = async function (fn, a) { var r = await _rpc(fn, Object.assign({ pw: masterPw }, a || {})); if (r.error) throw r.error; return r.data; };
    var profs = [], reqs = [], acts = [];
    try {
      var out = await Promise.all([call('admin_list_profiles'), call('admin_list_requests_v2'), call('admin_activity', { lim: 100 })]);
      profs = out[0] || []; reqs = out[1] || []; acts = out[2] || [];
    } catch (e) { console.error(e); return; }
    wrap = document.querySelector('#app .wrap'); if (!wrap || document.getElementById('v9-glance')) return;
    var grey = 'color:var(--dim)';
    var inner = function (b) { return (b.querySelector('h3') || {}).textContent || ''; };
    var placeAfter = function (el, after) { if (after && after.parentNode === wrap && after.nextSibling) wrap.insertBefore(el, after.nextSibling); else wrap.append(el); };

    var finder = null;
    // Today at a glance
    if (!off('glance')) try {
    var today = chiDate(), pending = reqs.filter(function (r) { return r.status === 'pending'; }).length;
    var glance = h('div', { class: 'box', id: 'v9-glance' }, h('h3', {}, 'Today at a glance'),
      profs.map(function (p) {
        var fresh = p.last_watched_date === today;
        var used = fresh ? (p.minutes_watched_today || 0) : 0, bonus = fresh ? (p.bonus_minutes_today || 0) : 0;
        var lim = effLimit(p) + bonus;
        var last = acts.filter(function (a) { return a.profile_name === p.name; })[0];
        return h('div', { style: 'margin-bottom:6px' }, h('b', {}, p.name), ' ' + used + ' of ' + (lim >= 9000 ? 'unlimited' : lim + ' min'),
          last ? h('small', { style: 'display:block;' + grey }, 'Last: ' + (last.title || 'a video') + ' · ' + chiWhen(last.started_at)) : '');
      }),
      h('div', { style: 'margin-top:6px' }, pending ? pending + ' request' + (pending === 1 ? '' : 's') + ' waiting' : 'No requests waiting'));

    var fst = wrap.querySelector('.box');
    if (fst) wrap.insertBefore(glance, fst); else wrap.append(glance);
    } catch (e) { console.error('v9 dashboard part "glance" skipped:', e); }

    if (!off('morerequests')) try {
    // New kinds of requests (playlist, topic, bonus minutes)
    var DONE_KEY = 'fs-v9-req-done', doneIds = {};
    try { doneIds = JSON.parse(localStorage.getItem(DONE_KEY) || '{}') || {}; } catch (x) {}
    var markDone = function (id) { doneIds[id] = 1; try { localStorage.setItem(DONE_KEY, JSON.stringify(doneIds)); } catch (x) {} };
    var topicish = function (r) { return r.kind === 'topic' || r.kind === 'playlist'; };
    var twoWeeksAgo = Date.now() - 14 * 86400000;
    // pending requests, plus approved topic/playlist requests you haven't added videos for yet (so the buttons don't vanish when you tap ✓)
    var others = reqs.filter(function (r) {
      if (r.kind === 'creator') return false;
      if (r.status === 'pending') return true;
      return r.status === 'approved' && topicish(r) && !doneIds[r.id] && new Date(r.created_at).getTime() > twoWeeksAgo;
    });
    var reqBox = null;
    if (others.length) {
      var label = { playlist: 'Playlist or show', topic: 'Topic', bonus: 'Bonus minutes' };
      reqBox = h('div', { class: 'box', id: 'v9-reqs' }, h('h3', {}, 'More requests'),
        h('small', { style: grey }, 'For topics and playlists: “Find videos” lets you pick, or “Add best 8 automatically” adds the top matches for you. For bonus minutes, you choose the amount.'),
        h('table', {}, others.map(function (r) {
          var mins = h('input', { type: 'number', value: 15, min: 1, max: 600, style: 'width:80px' });
          var note = h('div', { style: 'margin-top:6px;' + grey });
          var row = null;
          var act = async function (status) {
            try { await call('admin_set_request_v2', { rid: r.id, status: status, mins: r.kind === 'bonus' && status === 'approved' ? +mins.value : null }); dashboard(); }
            catch (e) { alert(e.message); }
          };
          var autoBtn = h('button', { class: 'mini', onclick: async function () {
            if (!finder) { alert('The video finder is turned off.'); return; }
            if (!confirm('Search “' + r.creator_name + '” and add the top 8 kid-friendly matches without reviewing them?')) return;
            autoBtn.disabled = true; note.textContent = 'Searching and adding…';
            try {
              var d = await finder.auto(r.creator_name, 8);
              if (r.status === 'pending') { try { await call('admin_set_request_v2', { rid: r.id, status: 'approved', mins: null }); } catch (x) {} }
              markDone(r.id);
              note.textContent = 'Added ' + d.added + ' new video' + (d.added === 1 ? '' : 's') + ' under “' + d.topic + '”' + (d.total > d.added ? ' (' + (d.total - d.added) + ' already in the app)' : '') + '. Request approved.';
            } catch (e) { note.textContent = e.message || 'Could not add. Try again.'; autoBtn.disabled = false; }
          } }, 'Add best 8 automatically');
          row = h('tr', {},
            h('td', {}, h('b', {}, r.kind === 'bonus' ? 'Bonus minutes' : r.creator_name), h('br'),
              h('small', {}, (r.who || 'Someone') + ' · ' + (label[r.kind] || r.kind) + (r.status === 'approved' ? ' · approved' : '') + (r.reason ? ' · ' + r.reason : '')),
              r.url ? h('div', {}, h('a', { href: r.url, target: '_blank', rel: 'noopener', style: 'color:var(--gold)' }, 'link')) : ''),
            h('td', {}, r.kind === 'bonus' ? h('div', {}, mins, ' min') : '',
              topicish(r) ? h('div', { style: 'margin-bottom:6px' },
                h('button', { class: 'mini', onclick: function () { if (finder) finder.run(r.creator_name); else alert('The video finder is turned off.'); } }, 'Find videos'), ' ', autoBtn) : '',
              r.status === 'pending'
                ? h('div', { style: 'margin-top:6px' }, h('button', { class: 'mini go', onclick: function () { act('approved'); } }, '✓'), ' ', h('button', { class: 'mini', onclick: function () { act('denied'); } }, '✗'))
                : h('div', { style: 'margin-top:6px' }, h('button', { class: 'mini', onclick: function () { markDone(r.id); row.remove(); } }, 'Done')),
              note));
          return row;
        })));
    }

    if (reqBox) {
      var first = wrap.querySelector('.box');
      if (typeof glance !== 'undefined' && glance && glance.parentNode === wrap) placeAfter(reqBox, glance);
      else if (first) wrap.insertBefore(reqBox, first); else wrap.append(reqBox);
    }
    } catch (e) { console.error('v9 dashboard part "morerequests" skipped:', e); }

    // Bedtime per child
    if (!off('bedtimebox')) try {
    var bed = h('div', { class: 'box', id: 'v9-bedtime' }, h('h3', {}, 'Bedtime'),
      h('small', { style: grey }, 'The screen locks with “Goodnight, name!” between these times (Central time). Clear both boxes to turn bedtime off for that child. “Allow tonight” lets one child keep watching until you turn it back on.'),
      profs.map(function (p) {
        var s = h('input', { type: 'time', value: hm(p.quiet_start), style: 'width:130px' }), e = h('input', { type: 'time', value: hm(p.quiet_end), style: 'width:130px' });
        var on = !!(p.quiet_start && p.quiet_end);
        return h('div', { class: 'box', style: 'background:var(--surf2)' },
          h('b', {}, p.name), h('small', { style: 'display:block;' + grey }, on ? 'Bedtime on' + (p.bedtime_override ? ' · allowed past bedtime' : '') : 'Bedtime off'),
          h('div', { class: 'row', style: 'margin-top:8px;align-items:center' }, 'From', s, 'to', e,
            h('button', { class: 'mini go', onclick: async function () {
              if (!!s.value !== !!e.value) return alert('Fill in both times, or clear both to turn bedtime off.');
              try { await call('admin_set_quiet', { pid: p.id, qs: s.value, qe: e.value }); dashboard(); } catch (x) { alert(x.message); }
            } }, 'Save'),
            on ? h('button', { class: 'mini' + (p.bedtime_override ? ' go' : ''), onclick: async function () {
              try { await call('admin_set_bedtime_override', { pid: p.id, on_: !p.bedtime_override }); dashboard(); } catch (x) { alert(x.message); }
            } }, p.bedtime_override ? 'Allowed (tap to turn bedtime back on)' : 'Allow tonight') : ''));
      }));
      var pb = [].slice.call(wrap.querySelectorAll('.box')).filter(function (b) { return inner(b) === 'Profiles and codes'; })[0];
      placeAfter(bed, pb);
    } catch (e) { console.error('v9 dashboard part "bedtimebox" skipped:', e); }

    // Watch history
    if (!off('historybox')) try {
    var shown = 25;
    var tbl = h('table', {});
    var more = h('button', { class: 'mini', onclick: function () { shown += 25; paint(); } }, 'Show more');
    var paint = function () {
      tbl.replaceChildren.apply(tbl, acts.slice(0, shown).map(function (a) {
        var m = a.seconds >= 60 ? Math.round(a.seconds / 60) + ' min' : (a.seconds > 0 ? 'under 1 min' : '');
        return h('tr', {}, h('td', {}, h('b', {}, a.profile_name || 'Someone'), ' · ' + (a.title || 'a video'),
          h('small', { style: 'display:block;' + grey }, [a.creator, a.device_name, m, chiWhen(a.started_at)].filter(Boolean).join(' · '))));
      }));
      more.style.display = shown >= acts.length ? 'none' : '';
    };
    var hist = h('div', { class: 'box', id: 'v9-history' }, h('h3', {}, 'Watch history'),
      acts.length ? '' : h('small', { style: grey }, 'Nothing yet. It fills in as the kids watch.'), tbl, more);
    paint();
      var pb2 = [].slice.call(wrap.querySelectorAll('.box')).filter(function (b) { return inner(b) === 'Profiles and codes'; })[0];
      placeAfter(hist, (typeof bed !== 'undefined' && bed && bed.parentNode === wrap) ? bed : pb2);
    } catch (e) { console.error('v9 dashboard part "historybox" skipped:', e); }

    // Find videos by category: type a category, the app searches YouTube, you tick what to add
    if (!off('find')) try {
    (function () {
      var q = h('input', { placeholder: 'A category, like dinosaurs, trains or science', style: 'max-width:340px' });
      var kidsBox = h('input', { type: 'checkbox' }); kidsBox.checked = true;
      var status = h('div', { style: 'margin:8px 0;' + grey });
      var list = h('div', {});
      var catName = h('input', { placeholder: 'Category name', style: 'max-width:220px' });
      var addBtn = h('button', { class: 'go' }, 'Add selected');
      var actions = h('div', { class: 'row', style: 'display:none;align-items:center;margin-top:8px' }, 'Save under category:', catName, addBtn);
      var found = [], picked = {};
      var paint = function () {
        list.replaceChildren.apply(list, found.map(function (x) {
          var cb = h('input', { type: 'checkbox' }); cb.checked = !!picked[x.id]; cb.disabled = !!x.added;
          cb.addEventListener('change', function () { picked[x.id] = cb.checked; count(); });
          return h('label', { style: 'display:flex;gap:10px;align-items:center;margin:8px 0;' + (x.added ? 'opacity:.55' : '') },
            cb, h('img', { src: x.thumb, alt: '', style: 'width:96px;height:54px;object-fit:cover;border-radius:6px;flex:none' }),
            h('span', {}, h('b', {}, x.title), h('small', { style: 'display:block;' + grey }, [x.channel, x.length, x.when, x.added ? '✓ Added' : ''].filter(Boolean).join(' · '))));
        }));
        count();
      };
      var count = function () {
        var n = found.filter(function (x) { return picked[x.id] && !x.added; }).length;
        addBtn.textContent = n ? 'Add ' + n + ' selected' : 'Add selected';
        actions.style.display = found.length ? '' : 'none';
      };
      var search = async function (text) {
        var term = (typeof text === 'string' ? text : q.value).trim();
        if (typeof text === 'string') q.value = text;
        if (term.length < 2) { status.textContent = 'Type a category first.'; return; }
        status.textContent = 'Searching…'; found = []; picked = {}; list.replaceChildren(); actions.style.display = 'none';
        var headers = { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY };
        if (SUPABASE_ANON_KEY.indexOf('eyJ') === 0) headers.Authorization = 'Bearer ' + SUPABASE_ANON_KEY;
        try {
          var r = await fetch(SUPABASE_URL + '/functions/v1/find-videos', { method: 'POST', headers: headers, body: JSON.stringify({ pw: masterPw, q: term, kids: kidsBox.checked }) });
          var d = await r.json().catch(function () { return {}; });
          if (!r.ok) throw new Error(d.error || d.message || 'Search failed (' + r.status + ')');
          found = d.results || [];
          var nice = term.replace(/\s+for kids$/i, ''); catName.value = nice.charAt(0).toUpperCase() + nice.slice(1);
          status.textContent = found.length + ' videos found. Look them over, tick the ones you want, then tap Add. Nothing is added until you do.';
          paint();
        } catch (e) { status.textContent = e.message; }
      };
      addBtn.addEventListener('click', async function () {
        var sel = found.filter(function (x) { return picked[x.id] && !x.added; });
        if (!sel.length) { status.textContent = 'Tick at least one video first.'; return; }
        var tp = catName.value.trim();
        if (tp.length < 2) { status.textContent = 'Type a category name first.'; return; }
        addBtn.disabled = true;
        var r = await _rpc('admin_add_found_videos', { pw: masterPw, topic: tp, items: sel.map(function (x) { return { id: x.id, title: x.title, channel: x.channel }; }) });
        addBtn.disabled = false;
        if (r.error) { status.textContent = r.error.message || 'Could not add. Try again.'; return; }
        sel.forEach(function (x) { x.added = true; picked[x.id] = false; });
        var dup = r.data.total - r.data.added;
        status.textContent = 'Added ' + r.data.added + ' new video' + (r.data.added === 1 ? '' : 's') + ' under “' + tp + '”' + (dup ? ' (' + dup + ' already in the app)' : '') + '.';
        try { await loadMedia(); } catch (e) {}
        paint();
      });
      var fetchList = async function (term) {
        var headers = { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY };
        if (SUPABASE_ANON_KEY.indexOf('eyJ') === 0) headers.Authorization = 'Bearer ' + SUPABASE_ANON_KEY;
        var r = await fetch(SUPABASE_URL + '/functions/v1/find-videos', { method: 'POST', headers: headers, body: JSON.stringify({ pw: masterPw, q: term, kids: kidsBox.checked }) });
        var d = await r.json().catch(function () { return {}; });
        if (!r.ok) throw new Error(d.error || d.message || 'Search failed (' + r.status + ')');
        return d.results || [];
      };
      var autoAdd = async function (term, n) {
        var pick = (await fetchList(term)).slice(0, n);
        if (!pick.length) throw new Error('No videos found for that. Try different words.');
        var nice = term.replace(/\s+for kids$/i, ''), tp = nice.charAt(0).toUpperCase() + nice.slice(1);
        var r = await _rpc('admin_add_found_videos', { pw: masterPw, topic: tp, items: pick.map(function (x) { return { id: x.id, title: x.title, channel: x.channel }; }) });
        if (r.error) throw r.error;
        try { await loadMedia(); } catch (e) {}
        return { added: r.data.added, total: r.data.total, topic: tp };
      };
      var autoBtnTop = h('button', { class: 'mini', onclick: async function () {
        var term = q.value.trim();
        if (term.length < 2) { status.textContent = 'Type a category first.'; return; }
        if (!confirm('Search “' + term + '” and add the top 8 matches without reviewing them?')) return;
        status.textContent = 'Searching and adding…';
        try { var d = await autoAdd(term, 8); status.textContent = 'Added ' + d.added + ' new video' + (d.added === 1 ? '' : 's') + ' under “' + d.topic + '”.'; }
        catch (e) { status.textContent = e.message || 'Could not add. Try again.'; }
      } }, 'Add best 8 automatically');
      q.addEventListener('keydown', function (e) { if (e.key === 'Enter') search(); });
      var box = h('div', { class: 'box', id: 'v9-finder' }, h('h3', {}, '🔎 Find videos by category'),
        h('small', { style: grey }, 'Type a category and the app looks up matching YouTube videos. You choose which ones to add.'),
        h('div', { class: 'row', style: 'margin-top:8px;align-items:center' }, q, h('button', { class: 'go', onclick: function () { search(); } }, 'Search'), autoBtnTop),
        h('label', { style: 'display:block;margin-top:6px;' + grey }, kidsBox, ' Kid-friendly search (adds “for kids” and uses YouTube Restricted Mode)'),
        status, list, actions);
      finder = { box: box, auto: autoAdd, run: function (text) {
        if (box.classList.contains('v9-closed')) { var t = box.querySelector('h3'); if (t) t.click(); }
        try { box.scrollIntoView(); } catch (e) {}
        search(text);
      } };
      var anyBox = [].slice.call(wrap.querySelectorAll('.box')).filter(function (b) { return /add anything/i.test(inner(b)); })[0];
      if (anyBox && anyBox.nextSibling) wrap.insertBefore(box, anyBox.nextSibling); else if (anyBox) wrap.append(box); else wrap.append(box);
    })();
    } catch (e) { console.error('v9 dashboard part "find" skipped:', e); }

    // Recommendations: ideas based on what the kids watch and ask for. Each is auto-checked; you add with one tap.
    if (!off('recommend')) try {
      (function () {
        var status = h('div', { style: 'margin:8px 0;' + grey }), out = h('div', {}), groups = [];
        var libHas = function (id) { try { return (media || []).some(function (m) { return String(m.video_url || '').indexOf(id) >= 0; }); } catch (e) { return false; } };
        var interests = function () {
          var counts = {};
          acts.forEach(function (a) { var c = String(a.creator || '').trim(); if (c && !/^live tv$/i.test(c)) counts[c] = (counts[c] || 0) + 1; });
          var creators = Object.keys(counts).sort(function (x, y) { return counts[y] - counts[x]; }).slice(0, 2);
          var topics = [];
          reqs.forEach(function (r) { if (r.kind === 'topic' && r.status !== 'denied' && topics.indexOf(r.creator_name) < 0) topics.push(r.creator_name); });
          try { (media || []).forEach(function (m) { if (m.topic && topics.indexOf(m.topic) < 0) topics.push(m.topic); }); } catch (e) {}
          var qs = creators.map(function (c) { return { label: 'More from ' + c, term: c, topic: c }; });
          topics.slice(0, 3).forEach(function (t) { qs.push({ label: 'More ideas for “' + t + '”', term: t, topic: t }); });
          return qs;
        };
        var fetchRecs = async function (term) {
          var headers = { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY };
          if (SUPABASE_ANON_KEY.indexOf('eyJ') === 0) headers.Authorization = 'Bearer ' + SUPABASE_ANON_KEY;
          var r = await fetch(SUPABASE_URL + '/functions/v1/find-videos', { method: 'POST', headers: headers, body: JSON.stringify({ pw: masterPw, q: term, kids: true }) });
          var d = await r.json().catch(function () { return {}; });
          if (!r.ok) throw new Error(d.error || d.message || 'Search failed (' + r.status + ')');
          return d.results || [];
        };
        var paint = function () {
          out.replaceChildren.apply(out, groups.map(function (g) {
            var nPicked = function () { return g.items.filter(function (x) { return x.picked && !x.added; }).length; };
            var nOk = function () { return g.items.filter(function (x) { return x.ok && !x.added; }).length; };
            var addChecked = h('button', { class: 'mini go' }), addVerified = h('button', { class: 'mini' });
            var upd = function () { addChecked.textContent = 'Add checked (' + nPicked() + ')'; addVerified.textContent = 'Auto-add all verified (' + nOk() + ')'; };
            var send = async function (arr, btn) {
              if (!arr.length) { g.msg = 'Nothing to add.'; paint(); return; }
              btn.disabled = true;
              var r = await _rpc('admin_add_found_videos', { pw: masterPw, topic: g.topic, items: arr.map(function (x) { return { id: x.id, title: x.title, channel: x.channel }; }) });
              if (r.error) { g.msg = r.error.message || 'Could not add. Try again.'; paint(); return; }
              arr.forEach(function (x) { x.added = true; x.picked = false; });
              g.msg = 'Added ' + r.data.added + ' new video' + (r.data.added === 1 ? '' : 's') + ' under “' + g.topic + '”.';
              try { await loadMedia(); } catch (e) {}
              paint();
            };
            addChecked.addEventListener('click', function () { send(g.items.filter(function (x) { return x.picked && !x.added; }), addChecked); });
            addVerified.addEventListener('click', function () {
              var arr = g.items.filter(function (x) { return x.ok && !x.added; });
              if (!arr.length) { g.msg = 'Nothing passed the checks. Look through the list yourself.'; paint(); return; }
              if (!confirm('Add the ' + arr.length + ' video' + (arr.length === 1 ? '' : 's') + ' that passed the checks under “' + g.topic + '”?')) return;
              send(arr, addVerified);
            });
            upd();
            return h('div', { class: 'box', style: 'background:var(--surf2)' }, h('b', {}, g.label),
              g.items.map(function (x) {
                var cb = h('input', { type: 'checkbox' }); cb.checked = !!x.picked; cb.disabled = !!x.added;
                cb.addEventListener('change', function () { x.picked = cb.checked; upd(); });
                return h('label', { style: 'display:flex;gap:10px;align-items:center;margin:8px 0;' + (x.added ? 'opacity:.55' : '') },
                  cb, h('img', { src: x.thumb, alt: '', style: 'width:96px;height:54px;object-fit:cover;border-radius:6px;flex:none' }),
                  h('span', {}, h('b', {}, x.title),
                    h('small', { style: 'display:block;' + grey }, [x.channel, x.length, x.when].filter(Boolean).join(' · ')),
                    h('small', { style: 'display:block' }, x.added ? '✓ Added' : (x.ok ? '✓ Passed checks' : '⚠ Look closer: ' + (x.flags || []).join(', ')), ' · ',
                      h('a', { href: 'https://www.youtube.com/watch?v=' + x.id, target: '_blank', rel: 'noopener', style: 'color:var(--gold)', onclick: function (e) { e.stopPropagation(); } }, 'Watch to verify'))));
              }),
              h('div', { class: 'row', style: 'margin-top:8px' }, addChecked, addVerified), h('div', { style: 'margin-top:6px;' + grey }, g.msg || ''));
          }));
        };
        var runBtn = h('button', { class: 'go' }, 'Get recommendations');
        runBtn.addEventListener('click', async function () {
          var qs = interests();
          groups = []; out.replaceChildren();
          if (!qs.length) { status.textContent = 'Nothing to base ideas on yet. After the kids watch some videos or ask for topics, ideas will show up here.'; return; }
          runBtn.disabled = true;
          var failed = '';
          for (var i = 0; i < qs.length; i++) {
            status.textContent = 'Looking for ideas… (' + (i + 1) + ' of ' + qs.length + ')';
            try {
              var list = await fetchRecs(qs[i].term);
              var items = list.filter(function (x) { return !libHas(x.id); }).slice(0, 8).map(function (x) { x.picked = !!x.ok; return x; });
              if (items.length) groups.push({ label: qs[i].label, topic: qs[i].topic, items: items, msg: '' });
            } catch (e) { failed = e.message; }
          }
          runBtn.disabled = false;
          status.textContent = groups.length ? 'Ideas ready. ✓ passed the automatic checks. ⚠ take a closer look before adding.' : (failed || 'No new ideas right now. Try again later.');
          paint();
        });
        var box = h('div', { class: 'box', id: 'v9-recs' }, h('h3', {}, '⭐ Recommendations'),
          h('small', { style: grey }, 'Ideas based on what your kids watch and the topics they ask for. Each video is checked automatically for length, live streams and worrying words. Nothing is added until you tap Add.'),
          h('div', { style: 'margin-top:8px' }, runBtn), status, out);
        var after = document.getElementById('v9-finder') || [].slice.call(wrap.querySelectorAll('.box')).filter(function (b) { return /add anything/i.test(inner(b)); })[0];
        if (after && after.nextSibling) wrap.insertBefore(box, after.nextSibling); else wrap.append(box);
      })();
    } catch (e) { console.error('v9 dashboard part "recommend" skipped:', e); }

    // ---- Fold-open sections: each heading has an arrow; tap it to open or close that section ----
    // Safety net: "Open all" button; any error opens everything; add ?nofold=1 to the address to switch this off.
    if (/[?&](nofold|notabs)=1/.test(location.search)) return;
    var foldBoxes = [];
    try {
      if (!document.getElementById('v9-fold-css')) {
        var st = document.createElement('style'); st.id = 'v9-fold-css';
        st.textContent = '.v9-fold>h3{cursor:pointer;-webkit-user-select:none;user-select:none}.v9-fold>h3::before{content:"\\25BE  ";color:var(--gold)}.v9-fold.v9-closed>h3::before{content:"\\25B8  "}.v9-fold.v9-closed>h3{margin-bottom:0}';
        document.head.append(st);
      }
      var KEY = 'fs-v9-open', saved = {};
      try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (x) {}
      var persist = function () { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (x) {} };
      var h3Of = function (box) { var c = box.children; for (var i = 0; i < c.length; i++) if (c[i].tagName === 'H3') return c[i]; return null; };
      var hideKid = function (c) { if (!c.hasAttribute('data-v9d')) c.setAttribute('data-v9d', c.style.display || ''); c.style.display = 'none'; };
      var showKid = function (c) { if (c.hasAttribute('data-v9d')) { c.style.display = c.getAttribute('data-v9d'); c.removeAttribute('data-v9d'); } };
      var setOpen = function (box, open) {
        var t = h3Of(box);
        box.classList.toggle('v9-closed', !open);
        if (t) t.setAttribute('aria-expanded', open ? 'true' : 'false');
        [].slice.call(box.children).forEach(function (c) { if (c !== t) { if (open) showKid(c); else hideKid(c); } });
      };
      var titleKey = function (t) { return (t.textContent || '').trim(); };
      var fold = function (box) {
        if (!box.classList || !box.classList.contains('box') || box.classList.contains('v9-fold')) return;
        var t = h3Of(box); if (!t) return;
        var key = titleKey(t), low = key.toLowerCase();
        box.classList.add('v9-fold'); foldBoxes.push(box);
        t.setAttribute('role', 'button'); t.setAttribute('tabindex', '0');
        var open = saved.hasOwnProperty(key) ? !!saved[key] : (low.indexOf('glance') >= 0 || low.indexOf('more requests') >= 0);
        setOpen(box, open);
        var toggle = function () { var now = box.classList.contains('v9-closed'); setOpen(box, now); saved[key] = now; persist(); };
        t.addEventListener('click', toggle);
        t.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
        if (window.MutationObserver) new MutationObserver(function (muts) {
          try { if (!box.classList.contains('v9-closed')) return; muts.forEach(function (m) { [].slice.call(m.addedNodes).forEach(function (n) { if (n.nodeType === 1 && n !== h3Of(box)) hideKid(n); }); }); } catch (err) {}
        }).observe(box, { childList: true });
      };
      var openAll = function (open) { foldBoxes.forEach(function (b) { setOpen(b, open); var t = h3Of(b); if (t) { saved[titleKey(t)] = open; } }); persist(); };
      var foldBar = h('div', { class: 'row', id: 'v9-foldbar', style: 'margin:0 0 12px' },
        h('button', { class: 'mini', onclick: function () { openAll(true); } }, 'Open all'),
        h('button', { class: 'mini', onclick: function () { openAll(false); } }, 'Close all'));
      var topbarEl = wrap.querySelector('.bar');
      if (topbarEl && topbarEl.nextSibling) wrap.insertBefore(foldBar, topbarEl.nextSibling); else wrap.insertBefore(foldBar, wrap.firstChild);
      [].slice.call(wrap.children).forEach(fold);
      // sections that other parts of the app add a moment later get an arrow too
      if (window.MutationObserver) new MutationObserver(function (muts) {
        try { muts.forEach(function (m) { [].slice.call(m.addedNodes).forEach(function (n) { if (n.parentNode === wrap) fold(n); }); }); } catch (err) {}
      }).observe(wrap, { childList: true });
    } catch (err) {
      console.error('fold skipped, showing everything', err);
      try {
        [].slice.call(wrap.querySelectorAll('[data-v9d]')).forEach(function (c) { c.style.display = c.getAttribute('data-v9d'); c.removeAttribute('data-v9d'); });
        [].slice.call(wrap.querySelectorAll('.v9-closed')).forEach(function (b) { b.classList.remove('v9-closed'); });
        var fb = document.getElementById('v9-foldbar'); if (fb) fb.remove();
      } catch (x) {}
    }
  }
  });

  // ---------- 6. one entry per device, and ask for a device name at login ----------
  guard('devices', function () {
  var DEV_KEY = 'fs-device-id', NAME_KEY = 'fs-device-name', memId = null;
  var GENERIC = { 'new device': 1, 'device': 1, 'iphone': 1, 'ipad': 1, 'mac': 1, 'android device': 1, 'tv': 1, 'windows computer': 1 };
  function cookieGet(k) { try { var m = document.cookie.match(new RegExp('(?:^|; )' + k + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : null; } catch (e) { return null; } }
  function cookieSet(k, v) { try { document.cookie = k + '=' + encodeURIComponent(v) + '; max-age=63072000; path=/; SameSite=Lax'; } catch (e) {} }
  function readId() {
    var v = null;
    try { v = localStorage.getItem(DEV_KEY); } catch (e) {}
    if (!v) v = cookieGet(DEV_KEY);
    if (!v) { try { if (window.name && window.name.indexOf(DEV_KEY + ':') === 0) v = window.name.slice(DEV_KEY.length + 1); } catch (e) {} }
    return v;
  }
  function writeId(id) {
    memId = id;
    try { localStorage.setItem(DEV_KEY, id); } catch (e) {}
    cookieSet(DEV_KEY, id);
    try { if (!window.name || window.name.indexOf(DEV_KEY + ':') === 0) window.name = DEV_KEY + ':' + id; } catch (e) {}
  }
  var _gdi = getDeviceId;
  getDeviceId = function () {
    try {
      if (memId) return memId;
      var id = readId() || _gdi();
      writeId(id); return id;
    } catch (e) { return _gdi(); }
  };
  function savedName() { var v = null; try { v = localStorage.getItem(NAME_KEY); } catch (e) {} return v || cookieGet(NAME_KEY); }
  function saveName(n) { try { localStorage.setItem(NAME_KEY, n); } catch (e) {} cookieSet(NAME_KEY, n); }

  function showNamePrompt(prefill) {
    if (document.getElementById('v9-devname')) return;
    var inp = h('input', { placeholder: 'For example: Landon’s iPad', maxlength: '40', style: 'max-width:320px' }), err = h('div', { class: 'err' });
    var save = h('button', { class: 'go', onclick: async function () {
      var v = inp.value.trim();
      if (v.length < 2) { err.textContent = 'Please type a name for this device.'; return; }
      if (GENERIC[v.toLowerCase()]) { err.textContent = 'Give it its own name, like “Landon’s iPad”.'; return; }
      save.disabled = true;
      var r = await _rpc('device_register', { did: getDeviceId(), dname: v });
      if (r.error || !r.data) { err.textContent = 'Could not save. Try again.'; save.disabled = false; return; }
      if (r.data !== getDeviceId()) writeId(r.data);
      saveName(v);
      var o = document.getElementById('v9-devname'); if (o) o.remove();
      try { devicePing(); } catch (e) {}
    } }, 'Save');
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') save.click(); });
    var ov = h('div', { class: 'overlay', id: 'v9-devname', style: 'z-index:70' },
      h('div', { style: 'font-size:56px' }, '📱'), h('h1', {}, 'Name this device'),
      h('div', {}, prefill ? 'This device is already in the list. Tap Save to confirm the name, or change it.' : 'Pick a name for this device, like “Landon’s iPad”. The app will remember it from now on. Every device needs a different name.'), inp, err, save);
    if (prefill) inp.value = prefill;
    document.body.append(ov);
    setTimeout(function () { try { inp.focus(); } catch (e) {} }, 50);
  }
  var devBusy = false;
  async function ensureDeviceName() {
    if (devBusy || document.getElementById('v9-devname') || savedName()) return;
    devBusy = true;
    try {
      var r = await _rpc('device_ping', { did: getDeviceId(), dname: defaultDeviceName(), cname: (me && me.name) || '', last_seq: 0 });
      if (r && r.error) return;
      var nm = r && r.data && r.data.name;
      showNamePrompt(nm && !GENERIC[String(nm).toLowerCase()] ? nm : '');
    } catch (e) { console.error(e); } finally { devBusy = false; }
  }
  var _homeDev = home;
  home = function (f) { _homeDev(f); try { ensureDeviceName(); } catch (e) {} };
  var _dashDev = dashboard;
  dashboard = async function () { await _dashDev(); try { ensureDeviceName(); } catch (e) {} };
  });


  // ---------- 7. Continue watching: remembers the exact spot and picks up where the child left off ----------
  guard('resume', function () {
    var progress = {};          // media id -> { seconds, duration, updated_at }
    var cur = null;             // the video being tracked right now

    function fmt(sec) {
      sec = Math.max(0, Math.floor(sec)); var hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
      return (hh ? hh + ':' + ('0' + mm).slice(-2) : mm) + ':' + ('0' + ss).slice(-2);
    }
    function isKid() { return !!(me && !me.is_parent && sessionPin); }
    async function loadProgress() {
      if (!isKid()) return;
      var r = await _rpc('get_progress', { input_pin: sessionPin });
      if (r && !r.error && Array.isArray(r.data)) { progress = {}; r.data.forEach(function (x) { progress[x.media_id] = x; }); }
    }
    function pos() {
      var ba = document.getElementById('v9-bgaudio');                 // the sound is playing in the background: that is the real position
      if (ba && ba.__mapped) { try { return ba.__mapped(); } catch (e) {} }   // a podcast version of a YouTube video: report the video's time
      if (ba && isFinite(ba.duration) && ba.duration > 0) return { t: ba.currentTime, d: ba.duration };
      var v = document.querySelector('#app video');
      if (v && isFinite(v.duration) && v.duration > 0) return { t: v.currentTime, d: v.duration };
      try { if (window.__yt && window.__yt.getDuration && window.__yt.getDuration() > 0) return { t: window.__yt.getCurrentTime(), d: window.__yt.getDuration() }; } catch (e) {}
      return null;
    }
    function send(s, force) {
      var p = pos(); if (!p || !isKid()) return;
      var t = Math.floor(p.t), d = Math.floor(p.d);
      if (!force && Math.abs(t - s.last) < 3) return;
      s.last = t;
      if (d > 0 && (t >= d * 0.95 || d - t < 20)) delete progress[s.m.id];
      else if (t >= 10) progress[s.m.id] = { media_id: s.m.id, seconds: t, duration: d, updated_at: new Date().toISOString() };
      Promise.resolve(_rpc('save_progress', { input_pin: sessionPin, mid: s.m.id, secs: t, dur: d })).catch(function () {});
    }
    function endTrack() { if (cur) { clearInterval(cur.tick); cur = null; } }
    function track(m) {
      endTrack();
      if (!isKid() || !m || !m.id) return;
      var s = { m: m, last: -99, gone: 0, tick: null };
      cur = s;
      s.tick = setInterval(function () {
        if (!document.querySelector('#app video, #app iframe')) { s.gone++; if (s.gone >= 2 && cur === s) endTrack(); return; }
        s.gone = 0; send(s, false);
      }, 3000);
    }
    function resumeAt(m) {
      var pr = progress[m.id]; if (!pr || pr.seconds < 10 || !isKid()) return;
      var target = pr.seconds, said = function () { try { toast('Picking up where you left off'); } catch (e) {} };
      var v = document.querySelector('#app video');
      if (v) {
        var go = function () { try { v.currentTime = target; } catch (e) {} };
        if (v.readyState >= 1) go(); else v.addEventListener('loadedmetadata', go, { once: true });
        said(); return;
      }
      var tries = 0, iv = setInterval(function () {
        tries++;
        try { var y = window.__yt; if (y && y.getDuration && y.getDuration() > 0) { y.seekTo(target, true); clearInterval(iv); said(); } } catch (e) {}
        if (tries > 30) clearInterval(iv);
      }, 300);
    }

    var _p = play;
    play = function (m) { var r = _p(m); try { if (!ytId(m.video_url) && document.querySelector('#app video')) { track(m); resumeAt(m); } } catch (e) {} return r; };
    var _py = playYouTube;
    playYouTube = async function (m, yid) { await _py(m, yid); try { track(m); resumeAt(m); } catch (e) {} };

    function addShelf(filter, w0) {
      if (filter && filter !== 'all') return;
      var wrapEl = document.querySelector('#app .wrap');
      if (!wrapEl || wrapEl !== w0) return;                       // the child already moved to another screen
      var old = document.getElementById('v9-continue'); if (old) old.remove();
      var grid = wrapEl.querySelector('.grid'); if (!grid || !isKid()) return;
      var list = []; try { list = Array.isArray(media) ? media : []; } catch (e) {}
      var items = Object.keys(progress).map(function (id) { return { p: progress[id], m: list.filter(function (x) { return x.id === id; })[0] }; })
        .filter(function (x) { return x.m && x.p.seconds >= 10; })
        .sort(function (a, b) { return String(b.p.updated_at).localeCompare(String(a.p.updated_at)); }).slice(0, 10);
      if (!items.length) return;
      var cards = items.map(function (x) {
        var c = miniCard(x.m), pct = x.p.duration ? Math.min(100, Math.round(x.p.seconds / x.p.duration * 100)) : 0;
        c.append(h('small', { style: 'display:block;opacity:.8' }, 'Resume at ' + fmt(x.p.seconds)),
          h('div', { style: 'height:4px;background:rgba(255,255,255,.25);border-radius:2px;margin-top:4px' }, h('div', { style: 'height:4px;width:' + pct + '%;background:var(--gold);border-radius:2px' })));
        return c;
      });
      var shelf = h('div', { id: 'v9-continue', class: 'v8-shelf v8-a' }, h('h3', {}, '▶ Continue watching'), h('div', { class: 'v6-row' }, cards));
      try { decorateThumbs(shelf); } catch (e) {}
      var sh = document.getElementById('v8-shelves');
      if (sh) sh.insertBefore(shelf, sh.firstChild); else wrapEl.insertBefore(shelf, grid);
    }
    var _h = home;
    home = function (f) {
      try { if (cur) send(cur, true); endTrack(); } catch (e) {}       // save the exact spot before the player goes away
      _h(f);
      try {
        var w0 = document.querySelector('#app .wrap');
        addShelf(f, w0);                                                // show what we already know right away
        loadProgress().then(function () { addShelf(f, w0); }).catch(function () {});
      } catch (e) {}
    };
    document.addEventListener('visibilitychange', function () { try { if (document.hidden && cur) send(cur, true); } catch (e) {} });
    window.addEventListener('pagehide', function () { try { if (cur) send(cur, true); } catch (e) {} });
  });


  // ---------- 8. different limits for each day (applied right as the numbers arrive; the app's own math is untouched) ----------
  guard('daylimits', function () {
    var _r = sb.rpc;
    sb.rpc = function (fn, args) {
      var res = _r(fn, args);
      if (fn !== 'login_pin' && fn !== 'add_watched_minutes') return res;
      return Promise.resolve(res).then(function (r) {
        try {
          var d = r && r.data;
          if (d && typeof d === 'object' && (d.day_limits || d.limit_overrides)) { var e = effLimit(d); d.weekday_limit_minutes = e; d.weekend_limit_minutes = e; }
        } catch (x) {}
        return r;
      });
    };
  });

  // ---------- 9. video levels: each child sees only videos at or below their level ----------
  guard('levels', function () {
    var _lm = loadMedia;
    loadMedia = async function () {
      var r = await _lm.apply(this, arguments);
      try { if (isKidNow() && Array.isArray(media)) { var lv = +me.level || 3; media = media.filter(function (m) { return (+m.min_level || 1) <= lv; }); } } catch (e) {}
      return r;
    };
  });

  // ---------- 10. kids: search box + Surprise me ----------
  guard('kidsearch', function () {
    var _h = home;
    home = function (f) {
      _h(f);
      try {
        if (!isKidNow() || (f && f !== 'all')) return;
        var wrapEl = document.querySelector('#app .wrap'), tabs = wrapEl && wrapEl.querySelector('.row');
        if (!tabs || document.getElementById('v9-search')) return;
        var pool = function () { return (Array.isArray(media) ? media : []); };
        var inp = h('input', { placeholder: '🔍 Search videos', 'aria-label': 'Search videos', style: 'flex:1;min-width:150px' });
        var surprise = h('button', { onclick: function () {
          var ok = pool().filter(function (m) { return (m.video_url || m.audio_url) && m.category !== 'live'; });
          if (!ok.length) { try { toast('Nothing to play yet'); } catch (e) {} return; }
          miniCard(ok[Math.floor(Math.random() * ok.length)]).click();
        } }, '🎲 Surprise me');
        var bar = h('div', { id: 'v9-search', class: 'row', style: 'margin:10px 0;align-items:center' }, inp, surprise);
        var out = h('div', { id: 'v9-results' });
        tabs.parentNode.insertBefore(bar, tabs.nextSibling); bar.parentNode.insertBefore(out, bar.nextSibling);
        var others = function (hide) {
          ['v8-shelves', 'v9-continue', 'v9-favs'].forEach(function (id) { var e = document.getElementById(id); if (e) e.style.display = hide ? 'none' : ''; });
          var g = wrapEl.querySelector('.grid'); if (g) g.style.display = hide ? 'none' : '';
        };
        inp.addEventListener('input', function () {
          var q = inp.value.trim().toLowerCase();
          out.replaceChildren();
          if (q.length < 2) { others(false); return; }
          others(true);
          var hit = pool().filter(function (m) { return [m.title, m.creator, m.topic].join(' ').toLowerCase().indexOf(q) >= 0; }).slice(0, 30);
          out.append(hit.length
            ? h('div', { class: 'v8-shelf v8-b' }, h('h3', {}, hit.length + ' found'), h('div', { class: 'v6-row', style: 'flex-wrap:wrap' }, hit.map(miniCard)))
            : h('p', { class: 'pill' }, 'Nothing found. Try another word, or ask a parent to add it.'));
          try { decorateThumbs(out); } catch (e) {}
        });
      } catch (e) { console.error(e); }
    };
  });

  // ---------- 11. kids: "5 minutes left" warning ----------
  guard('timewarn', function () {
    var said = {};
    setInterval(function () {
      try {
        if (!isKidNow() || !document.querySelector('#app video, #app iframe')) return;
        var left = remaining(me), day = chiDate();
        if (left > 9000) return;
        if (left <= 1 && !said[day + 'a']) { said[day + 'a'] = 1; toast('⏰ Last minute! Time to finish up.', 7000); }
        else if (left <= 5 && left > 1 && !said[day + 'b']) { said[day + 'b'] = 1; toast('⏰ ' + left + ' minutes left today', 7000); }
      } catch (e) {}
    }, 15000);
  });

  // ---------- 12. kids: favorites (star on the player screen, My favorites row) ----------
  guard('favorites', function () {
    var favs = {};
    async function loadFavs() {
      if (!isKidNow()) return;
      var r = await _rpc('get_favorites', { input_pin: sessionPin });
      if (r && !r.error && Array.isArray(r.data)) { favs = {}; r.data.forEach(function (id) { favs[id] = 1; }); }
    }
    function addButton(m) {
      if (!isKidNow() || !m || !m.id) return;
      var row = document.querySelector('#app .wrap .row'); if (!row || row.querySelector('.v9-fav')) return;
      var b = h('button', { class: 'v9-fav' });
      var upd = function () { b.textContent = favs[m.id] ? '⭐ Favorite' : '☆ Favorite'; };
      upd();
      b.addEventListener('click', async function () {
        b.disabled = true;
        var r = await _rpc('toggle_favorite', { input_pin: sessionPin, mid: m.id });
        b.disabled = false;
        if (r && !r.error) { if (r.data) favs[m.id] = 1; else delete favs[m.id]; upd(); }
      });
      row.append(b);
      loadFavs().then(upd).catch(function () {});
    }
    var _p = play;
    play = function (m) { var r = _p(m); try { if (!ytId(m.video_url) && document.querySelector('#app video')) addButton(m); } catch (e) {} return r; };
    var _py = playYouTube;
    playYouTube = async function (m, yid) { await _py(m, yid); try { addButton(m); } catch (e) {} };
    function addShelf(filter, w0) {
      if (filter && filter !== 'all') return;
      var wrapEl = document.querySelector('#app .wrap'); if (!wrapEl || wrapEl !== w0 || !isKidNow()) return;
      var old = document.getElementById('v9-favs'); if (old) old.remove();
      var grid = wrapEl.querySelector('.grid'); if (!grid) return;
      var list = []; try { list = Array.isArray(media) ? media : []; } catch (e) {}
      var items = Object.keys(favs).map(function (id) { return list.filter(function (x) { return x.id === id; })[0]; }).filter(Boolean).slice(0, 14);
      if (!items.length) return;
      var shelf = h('div', { id: 'v9-favs', class: 'v8-shelf v8-c' }, h('h3', {}, '⭐ My favorites'), h('div', { class: 'v6-row' }, items.map(miniCard)));
      try { decorateThumbs(shelf); } catch (e) {}
      var sh = document.getElementById('v8-shelves'), cont = document.getElementById('v9-continue');
      if (sh) { if (cont && cont.parentNode === sh) sh.insertBefore(shelf, cont.nextSibling); else sh.insertBefore(shelf, sh.firstChild); }
      else wrapEl.insertBefore(shelf, grid);
    }
    var _h = home;
    home = function (f) {
      _h(f);
      try { var w0 = document.querySelector('#app .wrap'); addShelf(f, w0); loadFavs().then(function () { addShelf(f, w0); }).catch(function () {}); } catch (e) {}
    };
  });

  // ---------- 13. kids: movie night banner ----------
  guard('movie', function () {
    var _h = home;
    home = function (f) {
      _h(f);
      (async function () {
        try {
          if (!isKidNow() || (f && f !== 'all')) return;
          var wrapEl = document.querySelector('#app .wrap'), tabs = wrapEl && wrapEl.querySelector('.row');
          if (!tabs || document.getElementById('v9-movie')) return;
          var r = await _rpc('get_next_movie');
          if (!r || r.error || !r.data || document.querySelector('#app .wrap') !== wrapEl || document.getElementById('v9-movie')) return;
          var d = r.data, offset = Date.parse(d.now) - Date.now(), start = Date.parse(d.starts_at);
          var line = h('div', {}), btn = h('span', {});
          var banner = h('div', { id: 'v9-movie', class: 'v8-shelf v8-d', style: 'margin:10px 0' }, h('h3', {}, '🍿 Movie night'), h('b', {}, d.title), line, btn);
          var paint = function () {
            var left = start - (Date.now() + offset), when = new Date(start).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' });
            if (left > 0) {
              var mins = Math.round(left / 60000), txt = mins >= 60 ? Math.floor(mins / 60) + ' h ' + (mins % 60) + ' min' : mins + ' min';
              line.textContent = when + ' · starts in ' + txt; btn.replaceChildren();
            } else {
              line.textContent = 'It’s time!';
              var m = (Array.isArray(media) ? media : []).filter(function (x) { return x.id === d.media_id; })[0];
              btn.replaceChildren(m ? h('button', { class: 'go', onclick: function () { miniCard(m).click(); } }, '▶ Watch now') : h('small', {}, 'Ask a parent to start it'));
            }
          };
          paint();
          tabs.parentNode.insertBefore(banner, tabs.nextSibling);
          var iv = setInterval(function () { if (!document.getElementById('v9-movie')) { clearInterval(iv); return; } paint(); }, 30000);
        } catch (e) { console.error(e); }
      })();
    };
  });

  // ---------- 14. everyone: Pause all screens ----------
  guard('pause', function () {
    var state = { paused: false }, at = 0;
    function render() {
      var ov = document.getElementById('v9-pause');
      if (!state.paused || !isKidNow()) { if (ov) ov.remove(); return; }
      pauseEverything();
      var left = Math.max(0, state.seconds_left - Math.floor((Date.now() - at) / 1000)), mins = Math.ceil(left / 60);
      var text = mins > 1 ? 'Back in about ' + mins + ' minutes' : 'Back in a minute';
      if (ov) { var t = ov.querySelector('.v9-left'); if (t) t.textContent = text; return; }
      document.body.append(h('div', { class: 'overlay', id: 'v9-pause', style: 'z-index:58;background:#0b1f26' },
        h('div', { style: 'font-size:72px' }, '⏸'), h('h1', {}, 'Screens are paused'),
        h('div', {}, state.message || 'We’ll be back soon!'), h('div', { class: 'v9-left' }, text)));
    }
    async function poll() {
      if (!isKidNow()) { render(); return; }
      var r = await _rpc('get_pause');
      if (r && !r.error && r.data) { state = r.data; at = Date.now(); render(); }
    }
    setInterval(function () { try { poll(); } catch (e) {} }, 30000);
    setInterval(function () { try { render(); } catch (e) {} }, 10000);
    var _h = home;
    home = function (f) { _h(f); try { poll(); } catch (e) {} };
  });

  // ---------- 15. parent mode: Ideas, Pause, Daily limits, Video levels, Movie night ----------
  guard('parentextras', function () {
    var _d = dashboard;
    dashboard = async function () { await _d(); try { await extras(); } catch (e) { console.error(e); } };
    var grey = 'color:var(--dim)';
    var call = async function (fn, a) { var r = await _rpc(fn, Object.assign({ pw: masterPw }, a || {})); if (r.error) throw r.error; return r.data; };
    var titleOf = function (b) { return (b.querySelector('h3') || {}).textContent || ''; };
    var findBox = function (re) { return [].slice.call(document.querySelectorAll('#app .wrap > .box')).filter(function (b) { return re.test(titleOf(b)); })[0]; };
    var putAfter = function (box, re) {
      var wrap = document.querySelector('#app .wrap'), ref = typeof re === 'string' ? document.getElementById(re) : findBox(re);
      if (ref && ref.parentNode === wrap && ref.nextSibling) wrap.insertBefore(box, ref.nextSibling); else wrap.append(box);
    };
    var goTo = function (re) {
      var b = findBox(re); if (!b) return;
      if (b.classList.contains('v9-closed')) { var t = b.querySelector('h3'); if (t) t.click(); }
      try { b.scrollIntoView(); } catch (e) {}
    };
    var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    async function extras() {
      var wrap = document.querySelector('#app .wrap'); if (!wrap || document.getElementById('v9-ideas')) return;
      var safe = async function (fn, a) { try { return await call(fn, a); } catch (e) { return null; } };
      var got = await Promise.all([safe('admin_list_profiles'), safe('admin_list_movies'), safe('admin_list_devices'), safe('admin_list_requests_v2'), _rpc('get_pause').then(function (r) { return r && r.data; }).catch(function () { return null; })]);
      var profs = got[0] || [], movies = got[1] || [], devices = got[2] || [], reqs = got[3] || [], pause = got[4] || { paused: false };
      wrap = document.querySelector('#app .wrap'); if (!wrap || document.getElementById('v9-ideas')) return;
      var list = []; try { list = Array.isArray(media) ? media : []; } catch (e) {}

      // ---- Ideas ----
      try {
        var ideas = [];
        var nb = profs.filter(function (p) { return !p.quiet_start; }).map(function (p) { return p.name; });
        if (nb.length) ideas.push(['Set a bedtime for ' + nb.join(', ') + '.', /^Bedtime/]);
        var gen = /^(new device|device|iphone|ipad|mac|android device|tv|windows computer)$/i;
        var gd = (Array.isArray(devices) ? devices : []).filter(function (d) { return gen.test(String(d.name || '').trim()); }).length;
        if (gd) ideas.push([gd + ' device' + (gd === 1 ? ' has' : 's have') + ' a generic name. Give each its own name.', /Devices/]);
        var pend = reqs.filter(function (r) { return r.status === 'pending'; }).length;
        if (pend) ideas.push([pend + ' request' + (pend === 1 ? ' is' : 's are') + ' waiting for you.', /More requests|^Requests/]);
        if (profs.length > 1 && profs.every(function (p) { return !Object.keys(p.day_limits || {}).length && !Object.keys(p.limit_overrides || {}).length; })) ideas.push(['Try different time limits for school nights, weekends or holidays.', /Daily limits/]);
        if (profs.length > 1 && profs.every(function (p) { return (+p.level || 3) === 3; })) ideas.push(['If your kids are different ages, set video levels so the little ones only see what fits.', /Video levels/]);
        if (!movies.length) ideas.push(['Plan a movie night. The kids see a countdown on their screens.', /Movie night/]);
        if (list.length < 30) ideas.push(['Your library is small. Try “Find videos by category” to fill it up.', /Find videos by category/]);
        ideas = ideas.slice(0, 6);
        var ib = h('div', { class: 'box', id: 'v9-ideas' }, h('h3', {}, '💡 Ideas for you'),
          ideas.length ? ideas.map(function (x) { return h('div', { class: 'row', style: 'align-items:center;margin:6px 0' }, h('span', { style: 'flex:1' }, x[0]), h('button', { class: 'mini', onclick: function () { goTo(x[1]); } }, 'Go')); })
                       : h('small', { style: grey }, 'You’re all set up. Nothing to suggest right now. 🎉'));
        if (findBox(/More requests/)) putAfter(ib, /More requests/); else putAfter(ib, 'v9-glance');
      } catch (e) { console.error('ideas skipped', e); }

      // ---- Pause all screens ----
      try {
        var msg = h('input', { placeholder: 'Message for the kids (optional)', style: 'max-width:340px', maxlength: '140' });
        var run = async function (mins) { try { await call('admin_pause_all', { mins: mins, msg: msg.value.trim() }); dashboard(); } catch (e) { alert(e.message); } };
        var status = pause.paused ? 'Paused until ' + new Date(pause.until).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + '.' : 'Screens are on.';
        var pb = h('div', { class: 'box', id: 'v9-pausebox' }, h('h3', {}, '⏸ Pause all screens'),
          h('small', { style: grey }, 'Pauses every signed-in kid screen at once, for dinner, homework or bedtime. Your own parent mode keeps working.'),
          h('div', { style: 'margin:8px 0;font-weight:600' }, status), msg,
          h('div', { class: 'row', style: 'margin-top:8px' },
            [15, 30, 60].map(function (m) { return h('button', { class: 'mini', onclick: function () { run(m); } }, 'Pause ' + m + ' min'); }),
            pause.paused ? h('button', { class: 'mini go', onclick: async function () { try { await call('admin_resume_all'); dashboard(); } catch (e) { alert(e.message); } } }, 'Resume now') : ''));
        putAfter(pb, 'v9-ideas');
      } catch (e) { console.error('pause box skipped', e); }

      // ---- Daily limits ----
      try {
        var dlb = h('div', { class: 'box', id: 'v9-daylimits' }, h('h3', {}, '📅 Daily limits'),
          h('small', { style: grey }, 'Set a different limit for any day of the week, or a special date like a holiday. Blank means the normal weekday or weekend limit.'),
          profs.map(function (p) {
            var dl = Object.assign({}, p.day_limits || {}), ov = Object.assign({}, p.limit_overrides || {});
            var inputs = DAYS.map(function (n, i) {
              return h('label', { style: 'display:inline-block;margin:4px 8px 4px 0' }, n + ' ',
                h('input', { type: 'number', min: 0, max: 600, 'data-d': String(i), value: dl[i] !== undefined ? dl[i] : '', placeholder: String(i === 0 || i === 6 ? p.weekend_limit_minutes : p.weekday_limit_minutes), style: 'width:62px' }));
            });
            var spList = h('div', {});
            var paintSp = function () {
              spList.replaceChildren.apply(spList, Object.keys(ov).sort().map(function (k) {
                return h('div', { style: 'margin:3px 0' }, k + ': ' + ov[k] + ' min ', h('button', { class: 'mini', onclick: function () { delete ov[k]; paintSp(); } }, '✕'));
              }));
            };
            paintSp();
            var sd = h('input', { type: 'date' }), sm = h('input', { type: 'number', min: 0, max: 600, placeholder: 'minutes', style: 'width:90px' });
            var addSp = h('button', { class: 'mini', onclick: function () { if (!sd.value || sm.value === '') return; ov[sd.value] = +sm.value; sd.value = ''; sm.value = ''; paintSp(); } }, 'Add date');
            var unl = p.weekday_limit_minutes >= 9000 || p.weekend_limit_minutes >= 9000;
            return h('div', { class: 'box', style: 'background:var(--surf2)' }, h('b', {}, p.name),
              unl ? h('small', { style: 'display:block;' + grey }, 'Unlimited time is on for this child, so daily limits are ignored until you turn it off.') : '',
              h('div', {}, inputs), h('div', { style: 'margin-top:6px' }, h('small', { style: grey }, 'Special dates'), spList,
                h('div', { class: 'row', style: 'align-items:center' }, sd, sm, addSp)),
              h('button', { class: 'mini go', style: 'margin-top:8px', onclick: async function (ev) {
                var dlOut = {}; [].slice.call(ev.target.parentNode.querySelectorAll('input[data-d]')).forEach(function (el) { if (el.value !== '') dlOut[el.getAttribute('data-d')] = +el.value; });
                try { await call('admin_set_day_limits', { pid: p.id, dl: dlOut, ov: ov }); dashboard(); } catch (e) { alert(e.message); }
              } }, 'Save ' + p.name + '’s limits'));
          }));
        putAfter(dlb, /^Bedtime/);
      } catch (e) { console.error('daily limits skipped', e); }

      // ---- Video levels ----
      try {
        var lvNames = { 1: 'Little kids', 2: 'Big kids', 3: 'Oldest (sees everything)' };
        var vNames = { 1: 'For everyone', 2: 'Big kids and up', 3: 'Oldest only' };
        var byCreator = {};
        list.forEach(function (m) { var c = m.creator || 'Unknown'; (byCreator[c] = byCreator[c] || { n: 0, lv: 1 }).n++; byCreator[c].lv = Math.max(byCreator[c].lv, +m.min_level || 1); });
        var names = Object.keys(byCreator).sort(function (a, b) { return byCreator[b].n - byCreator[a].n; });
        var shownN = 10, cList = h('div', {}), more = h('button', { class: 'mini' }, 'Show more');
        var cStatus = h('div', { style: 'margin-top:6px;' + grey });
        var paintC = function () {
          cList.replaceChildren.apply(cList, names.slice(0, shownN).map(function (c) {
            var sel = h('select', {}, [1, 2, 3].map(function (n) { var o = h('option', { value: n }, vNames[n]); if (n === byCreator[c].lv) o.selected = true; return o; }));
            sel.addEventListener('change', async function () {
              try { var n = await call('admin_set_creator_level', { creator_name: c, lvl: +sel.value }); byCreator[c].lv = +sel.value; cStatus.textContent = c + ': ' + n + ' video' + (n === 1 ? '' : 's') + ' set to “' + vNames[+sel.value] + '”.'; try { await loadMedia(); } catch (x) {} }
              catch (e) { cStatus.textContent = e.message; }
            });
            return h('div', { class: 'row', style: 'align-items:center;margin:4px 0' }, h('span', { style: 'flex:1' }, c + ' (' + byCreator[c].n + ')'), sel);
          }));
          more.style.display = shownN >= names.length ? 'none' : '';
        };
        more.addEventListener('click', function () { shownN += 15; paintC(); });
        paintC();
        var lb = h('div', { class: 'box', id: 'v9-levels' }, h('h3', {}, '🎚 Video levels'),
          h('small', { style: grey }, 'Each child has a level, and each creator’s videos have a minimum level. A child only sees videos at or below their level. Everything starts open to everyone.'),
          h('div', { style: 'margin-top:8px' }, h('b', {}, 'What each child can see')),
          profs.map(function (p) {
            var sel = h('select', {}, [1, 2, 3].map(function (n) { var o = h('option', { value: n }, lvNames[n]); if (n === (+p.level || 3)) o.selected = true; return o; }));
            sel.addEventListener('change', async function () { try { await call('admin_set_level', { pid: p.id, lvl: +sel.value }); cStatus.textContent = p.name + ' is now “' + lvNames[+sel.value] + '”.'; } catch (e) { cStatus.textContent = e.message; } });
            return h('div', { class: 'row', style: 'align-items:center;margin:4px 0' }, h('span', { style: 'flex:1' }, p.name), sel);
          }),
          h('div', { style: 'margin-top:10px' }, h('b', {}, 'Who each creator is for')), cList, more, cStatus);
        putAfter(lb, 'v9-daylimits');
      } catch (e) { console.error('levels box skipped', e); }

      // ---- Movie night ----
      try {
        var pick = h('select', { style: 'max-width:100%' }, list.slice().sort(function (a, b) { return String(a.title).localeCompare(String(b.title)); }).slice(0, 400).map(function (m) { return h('option', { value: m.id }, m.title + ' (' + m.creator + ')'); }));
        var when = h('input', { type: 'datetime-local' }), ttl = h('input', { placeholder: 'Title shown to kids (optional)', style: 'max-width:300px' });
        var mb = h('div', { class: 'box', id: 'v9-moviebox' }, h('h3', {}, '🍿 Movie night'),
          h('small', { style: grey }, 'Pick a video and a time. Kids see a countdown on their home screen, then a Watch now button.'),
          h('div', { style: 'margin:8px 0' }, pick), h('div', { class: 'row', style: 'align-items:center' }, when, ttl,
            h('button', { class: 'mini go', onclick: async function () {
              if (!when.value) return alert('Pick a date and time first.');
              try { await call('admin_schedule_movie', { mid: pick.value, starts: new Date(when.value).toISOString(), ttl: ttl.value.trim() }); dashboard(); } catch (e) { alert(e.message); }
            } }, 'Schedule')),
          movies.length ? h('div', { style: 'margin-top:10px' }, h('b', {}, 'Coming up'), movies.map(function (m) {
            return h('div', { class: 'row', style: 'align-items:center;margin:4px 0' }, h('span', { style: 'flex:1' }, m.title + ' · ' + new Date(m.starts_at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })),
              h('button', { class: 'mini', onclick: async function () { try { await call('admin_cancel_movie', { movie_id: m.id }); dashboard(); } catch (e) { alert(e.message); } } }, 'Cancel'));
          })) : '');
        var anchor = document.getElementById('v9-recs') ? 'v9-recs' : (document.getElementById('v9-finder') ? 'v9-finder' : null);
        if (anchor) putAfter(mb, anchor); else document.querySelector('#app .wrap').append(mb);
      } catch (e) { console.error('movie box skipped', e); }

      // ---- Podcast versions: pair a YouTube video with a podcast of the same thing, so it keeps playing when the app is closed ----
      try {
        var yts = list.filter(function (m) { return /youtu/.test(String(m.video_url || '')); });
        var TRIED = 'fs-v9-podtried', tried = {};
        try { tried = JSON.parse(localStorage.getItem(TRIED) || '{}') || {}; } catch (x) {}
        var saveTried = function () { try { localStorage.setItem(TRIED, JSON.stringify(tried)); } catch (x) {} };
        var short = function (t) { t = String(t || ''); return t.length > 48 ? t.slice(0, 46) + '…' : t; };
        var pStatus = h('div', { style: 'margin:8px 0;' + grey }), pOut = h('div', {}), pCount = h('div', { style: 'margin:6px 0;font-weight:600' });
        var countLine = function () { pCount.textContent = yts.filter(function (m) { return m.audio_url; }).length + ' of ' + yts.length + ' YouTube videos have a podcast version.'; };
        countLine();
        var fetchPod = async function (m) {
          var headers = { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY };
          if (SUPABASE_ANON_KEY.indexOf('eyJ') === 0) headers.Authorization = 'Bearer ' + SUPABASE_ANON_KEY;
          var r = await fetch(SUPABASE_URL + '/functions/v1/find-podcast', { method: 'POST', headers: headers, body: JSON.stringify({ pw: masterPw, title: m.title, creator: m.creator, minutes: m.duration_seconds ? Math.round(m.duration_seconds / 60) : 0 }) });
          var d = await r.json().catch(function () { return {}; });
          if (!r.ok) throw new Error(d.error || d.message || 'Search failed (' + r.status + ')');
          return d;
        };
        var doLink = async function (m, c) { await call('admin_link_podcast', { mid: m.id, audio: c.audio }); m.audio_url = c.audio; countLine(); try { await loadMedia(); } catch (x) {} };
        var reviewBlock = function (m, cands) {
          var box = h('div', { class: 'box', style: 'background:var(--surf2)' }, h('b', {}, '“' + short(m.title) + '”'), h('small', { style: 'display:block;' + grey }, 'Same video? Listen first, then tap Link.'));
          cands.forEach(function (c) {
            var msg = h('small', { style: 'display:block;' + grey });
            var btn = h('button', { class: 'mini go', onclick: async function () {
              btn.disabled = true;
              try { await doLink(m, c); msg.textContent = '✓ Linked. It will play as a podcast when the app is closed.'; } catch (e) { msg.textContent = e.message; btn.disabled = false; }
            } }, 'Link');
            box.append(h('div', { style: 'margin:8px 0;padding-top:8px;border-top:1px solid rgba(255,255,255,.12)' }, h('b', {}, c.title),
              h('small', { style: 'display:block;' + grey }, c.show + (c.minutes ? ' · ' + c.minutes + ' min' : '') + ' · ' + Math.round(c.score * 100) + '% match'),
              h('small', { style: 'display:block' }, c.flags && c.flags.length ? '⚠ ' + c.flags.join('; ') : '✓ Passed screening'),
              h('audio', { controls: 'controls', preload: 'none', src: c.audio, style: 'width:100%;margin:6px 0' }), btn, msg));
          });
          return box;
        };
        // One search-and-screen pass over a list of videos
        var runBatch = async function (todo, btn) {
          if (!todo.length) { pStatus.textContent = 'Everything here has been checked already, or already has a podcast version.'; return false; }
          btn.disabled = true; pOut.replaceChildren();
          var linkedN = 0, reviewN = 0, noneN = 0, failed = '';
          for (var i = 0; i < todo.length; i++) {
            var m = todo[i];
            pStatus.textContent = 'Looking… ' + (i + 1) + ' of ' + todo.length + ': ' + short(m.title);
            try {
              var d = await fetchPod(m);
              if (d.best) { await doLink(m, d.best); linkedN++; pOut.append(h('div', { style: 'margin:4px 0' }, '✓ Linked “' + short(m.title) + '” → ' + d.best.show + ': ' + short(d.best.title))); }
              else if ((d.candidates || []).length) { reviewN++; pOut.append(reviewBlock(m, d.candidates)); }
              else noneN++;
              tried[m.id] = 1;
            } catch (e) { failed = e.message; break; }
            await new Promise(function (r) { setTimeout(r, 1200); });
          }
          saveTried(); btn.disabled = false;
          pStatus.textContent = failed ? failed : 'Done. Linked ' + linkedN + ' automatically, ' + reviewN + ' need your look, ' + noneN + ' had no podcast version.';
          return !failed;
        };
        var autoBtn = h('button', { class: 'go' }, 'Auto-find for the next 10 videos');
        autoBtn.addEventListener('click', function () { runBatch(yts.filter(function (m) { return !m.audio_url && !tried[m.id]; }).slice(0, 10), autoBtn); });

        // Check by creator: pick a creator and look for podcast versions of just their videos
        var crOf = function (m) { return m.creator || 'Unknown'; };
        var byCr = {};
        yts.forEach(function (m) { var c = crOf(m); (byCr[c] = byCr[c] || { n: 0, l: 0 }).n++; if (m.audio_url) byCr[c].l++; });
        var crNames = Object.keys(byCr).sort(function (x, y) { return byCr[y].n - byCr[x].n; });
        var crSel = h('select', { style: 'max-width:100%' }, crNames.map(function (c) { return h('option', { value: c }, c + ' (' + byCr[c].n + ' video' + (byCr[c].n === 1 ? '' : 's') + (byCr[c].l ? ', ' + byCr[c].l + ' linked' : '') + ')'); }));
        var crInfo = h('small', { style: 'display:block;margin-top:4px;' + grey });
        var crTodo = function () { var c = crSel.value; return yts.filter(function (m) { return crOf(m) === c && !m.audio_url && !tried[m.id]; }); };
        var updCr = function () { var n = crTodo().length; crInfo.textContent = n ? n + ' video' + (n === 1 ? '' : 's') + ' not checked yet for this creator.' : 'Everything from this creator has been checked.'; };
        crSel.addEventListener('change', updCr); updCr();
        var crBtn = h('button', { class: 'go' }, 'Auto-find for this creator');
        crBtn.addEventListener('click', async function () {
          var all = crTodo(), ok = await runBatch(all.slice(0, 15), crBtn);
          if (ok && all.length > 15) pStatus.textContent += ' ' + (all.length - 15) + ' more from this creator. Tap again to continue.';
          updCr();
        });
        var crBlock = crNames.length ? h('div', { style: 'margin-top:10px' }, h('b', {}, 'Check by creator'), h('div', { style: 'margin:6px 0' }, crSel), h('div', {}, crBtn), crInfo) : '';
        var resetBtn = h('button', { class: 'mini', onclick: function () { tried = {}; saveTried(); pStatus.textContent = 'Skipped videos will be checked again next time.'; } }, 'Check skipped videos again');
        var pick = h('input', { placeholder: 'Or find one video by name…', style: 'max-width:340px' }), picks = h('div', {});
        pick.addEventListener('input', function () {
          var q = pick.value.trim().toLowerCase(); picks.replaceChildren();
          if (q.length < 3) return;
          yts.filter(function (m) { return (m.title + ' ' + m.creator).toLowerCase().indexOf(q) >= 0; }).slice(0, 6).forEach(function (m) {
            picks.append(h('div', { class: 'row', style: 'align-items:center;margin:4px 0' }, h('span', { style: 'flex:1' }, short(m.title) + ' (' + m.creator + ')' + (m.audio_url ? ' ✓' : '')),
              h('button', { class: 'mini', onclick: async function () {
                pStatus.textContent = 'Looking…'; pOut.replaceChildren();
                try { var d = await fetchPod(m); var c = d.candidates || []; pStatus.textContent = c.length ? 'Found ' + c.length + ' possible match' + (c.length === 1 ? '' : 'es') + '.' : 'No podcast version found for that one.'; if (c.length) pOut.append(reviewBlock(m, c)); }
                catch (e) { pStatus.textContent = e.message; }
              } }, 'Find podcast version')));
          });
        });
        var linked = yts.filter(function (m) { return m.audio_url; }).slice(0, 8);
        var linkedBlock = linked.length ? h('div', { style: 'margin-top:10px' }, h('b', {}, 'Linked'), linked.map(function (m) {
          return h('div', { class: 'row', style: 'align-items:center;margin:4px 0' }, h('span', { style: 'flex:1' }, short(m.title)),
            h('button', { class: 'mini', onclick: async function () { try { await call('admin_unlink_podcast', { mid: m.id }); m.audio_url = null; dashboard(); } catch (e) { alert(e.message); } } }, 'Unlink'));
        })) : '';
        var pbx = h('div', { class: 'box', id: 'v9-podbox' }, h('h3', {}, '🎧 Podcast versions'),
          h('small', { style: grey }, 'Pairs a video with a podcast of the same content (any show). When the app is closed or the screen locks, the podcast keeps playing. Every match is screened automatically. Only confident, clean matches are linked for you. The rest wait for your OK.'),
          pCount, crBlock, h('div', { class: 'row', style: 'align-items:center;margin-top:10px' }, autoBtn, resetBtn), pStatus, h('div', { style: 'margin-top:6px' }, pick, picks), pOut, linkedBlock);
        putAfter(pbx, 'v9-moviebox');
      } catch (e) { console.error('podcast box skipped', e); }
    }
  });


  // ---------- 16. Pop-out (picture-in-picture), lock-screen controls, and keep playing when the app is closed ----------
  guard('background', function () {
    var BG_SECS = (window.__v9test && window.__v9test.bgSecs) || 60;
    var bg = null;                     // { aud, tick, secs, was }
    var pref = function () { try { return localStorage.getItem('fs-v9-bg') !== '0'; } catch (e) { return true; } };
    var setPref = function (on) { try { localStorage.setItem('fs-v9-bg', on ? '1' : '0'); } catch (e) {} };
    var player = function () { return document.querySelector('#app video'); };
    var inPiP = function (v) { return !!(v.__v9pip || document.pictureInPictureElement === v || v.webkitPresentationMode === 'picture-in-picture'); };
    var canPiP = function (v) { return !!((document.pictureInPictureEnabled && v.requestPictureInPicture) || (v.webkitSupportsPresentationMode && v.webkitSupportsPresentationMode('picture-in-picture'))); };

    // Lock screen / notification controls (also tells the phone this is real media playback)
    function session(m) {
      try {
        if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
        navigator.mediaSession.metadata = new MediaMetadata({ title: m.title || '', artist: m.creator || '', album: 'Family Stream', artwork: m.thumbnail_url ? [{ src: m.thumbnail_url }] : [] });
        var active = function () { return (bg && bg.aud) || player(); };
        var set = function (a, f) { try { navigator.mediaSession.setActionHandler(a, f); } catch (e) {} };
        set('play', function () { var e = active(); if (e) e.play(); });
        set('pause', function () { var e = active(); if (e) e.pause(); });
        set('seekbackward', function () { var e = active(); if (e) e.currentTime = Math.max(0, e.currentTime - 10); });
        set('seekforward', function () { var e = active(); if (e) e.currentTime = e.currentTime + 10; });
        set('seekto', function (d) { var e = active(); if (e && d && typeof d.seekTime === 'number') e.currentTime = d.seekTime; });
      } catch (e) {}
    }

    function attach(m) {
      var v = player(); if (!v || !m) return;
      session(m);
      var prev = null;                                               // while popped out, keep counting the kids' time
      var enter = function () { v.__v9pip = true; if (prev === null) { prev = v.dataset.audio || ''; v.dataset.audio = '1'; } };
      var leave = function () { v.__v9pip = false; if (prev !== null) { v.dataset.audio = prev; prev = null; } };
      v.addEventListener('enterpictureinpicture', enter); v.addEventListener('leavepictureinpicture', leave);
      v.addEventListener('webkitpresentationmodechanged', function () { if (v.webkitPresentationMode === 'picture-in-picture') enter(); else leave(); });
      var row = document.querySelector('#app .wrap .row'); if (!row || row.querySelector('.v9-bgtools')) return;
      var tools = h('span', { class: 'v9-bgtools' });
      if (v.dataset.audio !== '1' && canPiP(v)) {
        tools.append(h('button', { onclick: async function () {
          try {
            if (document.pictureInPictureElement) await document.exitPictureInPicture();
            else if (v.requestPictureInPicture) await v.requestPictureInPicture();
            else if (v.webkitSetPresentationMode) v.webkitSetPresentationMode(v.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
          } catch (e) { try { toast('Pop-out is not available on this device'); } catch (x) {} }
        } }, '🗗 Pop-out'));
      }
      if (v.dataset.audio !== '1') {
        var tg = h('button', {}); var upd = function () { tg.textContent = pref() ? '🎧 Play in background: On' : '🎧 Play in background: Off'; };
        tg.addEventListener('click', function () { setPref(!pref()); upd(); }); upd(); tools.append(tg);
      }
      row.append(tools);
    }

    // Leaving the app: move the sound to an audio-only player so the phone keeps playing it.
    // restore(t, was, failed) puts things back when the app comes back (or if the audio could not start).
    function startBg(src, startAt, restore, mapped) {
      var aud = new Audio(); aud.id = 'v9-bgaudio'; aud.setAttribute('playsinline', ''); aud.preload = 'auto'; aud.src = src;
      aud.addEventListener('loadedmetadata', function () { try { if (isFinite(aud.duration) && startAt.v >= aud.duration - 5) startAt.v = 0; aud.currentTime = startAt.v; } catch (e) {} }, { once: true });
      if (mapped) aud.__mapped = function () { return mapped(aud); };
      var s = { aud: aud, secs: 0, tick: null, restore: restore };
      aud.style.display = 'none'; document.body.appendChild(aud);          // in the page, so pause / bedtime / time-up can find and stop it
      bg = s;
      var p = aud.play();
      if (p && p.catch) p.catch(function () { try { clearInterval(s.tick); } catch (e) {} if (bg === s) bg = null; try { aud.remove(); } catch (e) {} try { s.restore(null, true, true); } catch (e) {} });
      s.tick = setInterval(function () {
        try {
          if (aud.paused) return;
          s.secs++;
          if (s.secs < BG_SECS) return;
          s.secs = 0;
          if (!me || me.is_parent) return;
          _rpc('add_watched_minutes', { profile_id: me.id, mins: 1 }).then(function (r) {
            if (r && r.data) me = Object.assign({}, me, r.data);
            if (remaining(me) <= 0) { aud.pause(); try { timesUp(); } catch (e) {} }
          });
        } catch (e) {}
      }, 1000);
    }
    var ytCur = null;                  // the YouTube video on screen, so we know if it has a podcast version
    function enterBg() {
      try {
        if (bg) return;
        var v = player();
        if (v) {
          if (v.paused || v.ended || inPiP(v)) return;
          if (v.dataset.audio !== '1' && !pref()) return;
          var src = v.currentSrc || v.src; if (!src) return;
          v.pause();
          startBg(src, { v: v.currentTime }, function (t, was, failed) {
            if (failed) { try { v.play(); } catch (e) {} return; }
            try { v.currentTime = t; } catch (e) {}
            if (was) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
          });
          return;
        }
        // a YouTube video that has a podcast version of the same thing: play that instead
        var y = window.__yt, m = ytCur && ytCur.m;
        if (y && m && m.audio_url && pref() && y.getPlayerState && (y.getPlayerState() === 1 || y.getPlayerState() === 3)) {
          var base = y.getCurrentTime(), ydur = y.getDuration(), start = { v: base };
          try { y.pauseVideo(); } catch (e) {}
          startBg(m.audio_url, start, function (t, was, failed) {
            try {
              if (failed) { y.playVideo(); return; }
              y.seekTo(base + Math.max(0, t - start.v), true);       // the video catches up to how far the audio got
              if (was) y.playVideo();
            } catch (e) {}
          }, function (aud) { return { t: base + Math.max(0, aud.currentTime - start.v), d: ydur }; });
        }
      } catch (e) { console.error(e); }
    }
    function exitBg() {
      try {
        if (!bg) return;
        var s = bg; bg = null; clearInterval(s.tick);
        var t = s.aud.currentTime, was = !s.aud.paused;
        s.aud.pause(); s.aud.removeAttribute('src'); try { s.aud.load(); } catch (e) {}
        try { s.aud.remove(); } catch (e) {}
        s.restore(t, was, false);
      } catch (e) { console.error(e); }
    }
    document.addEventListener('visibilitychange', function () { if (document.hidden) enterBg(); else exitBg(); });

    var _p = play;
    play = function (m) { var r = _p(m); try { ytCur = null; if (!ytId(m.video_url) && document.querySelector('#app video')) attach(m); } catch (e) {} return r; };
    var _py = playYouTube;
    playYouTube = async function (m, yid) {
      await _py(m, yid);
      try {
        ytCur = { m: m };
        session(m);
        var row = document.querySelector('#app .wrap .row');
        if (m.audio_url && row && !row.querySelector('.v9-bgtools')) row.append(h('span', { class: 'v9-bgtools pill' }, '🎧 Plays as a podcast when you leave'));
      } catch (e) {}
    };
  });

  } catch (e) { console.error('v9 add-ons skipped (app runs as before):', e); }
})();
