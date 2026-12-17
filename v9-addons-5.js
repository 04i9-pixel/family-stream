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
    try { stopTimer(); } catch (x) {}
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
        var lim = (isWeekend() ? p.weekend_limit_minutes : p.weekday_limit_minutes) + bonus;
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

  } catch (e) { console.error('v9 add-ons skipped (app runs as before):', e); }
})();
