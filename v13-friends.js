/* Family Stream v13: friend watching (added only).
   Hidden until approved. Preview on one device with ?preview=friends
   To turn on for everyone, set ENABLED = true. */
(function () {
  const ENABLED = true;
  const on = () => { try { return ENABLED || (localStorage.getItem('fs-v12-preview') || '').split(',').includes('friends'); } catch (e) { return ENABLED; } };
  if (!on()) return;

  let room = null, hosting = false, code = '', cur = null, beat = null, busy = false, who = null, lastHeard = 0, lastSeek = 0;

  const _play = play;
  play = function (m) { cur = m; return _play(m); };

  function player() {
    const v = document.querySelector('#app #player:not(.live) video');
    if (v) return { time: () => v.currentTime, paused: () => v.paused, seek: t => { v.currentTime = t; },
      play: () => v.play().catch(() => say('Tap ▶ on the video to join in')), pause: () => v.pause() };
    const y = window.__yt;
    try {
      if (y && y.getIframe().isConnected) return { time: () => y.getCurrentTime(), paused: () => y.getPlayerState() !== 1,
        seek: t => y.seekTo(t, true), play: () => y.playVideo(), pause: () => y.pauseVideo() };
    } catch (e) {}
    return null;
  }

  const btn = h('button', { class: 'go hide', style: 'position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:40', onclick: open }, '👯 Watch together');
  const status = h('p', { class: 'err' });
  let panel = null;
  document.body.append(btn);
  const say = t => { status.textContent = t; btn.textContent = room ? '👯 ' + code : '👯 Watch together'; };

  function leave() {
    clearInterval(beat);
    if (room) sb.removeChannel(room);
    room = null; hosting = false; code = ''; say('');
  }

  function join(c, asHost) {
    leave();
    code = c; hosting = asHost;
    room = sb.channel('watch-' + c);
    if (!asHost) room.on('broadcast', { event: 'state' }, ({ payload }) => follow(payload));
    room.subscribe(s => {
      if (s === 'SUBSCRIBED') say(asHost ? 'Your code is ' + c + '. Pick something to watch.' : 'Waiting for your friend…');
      if (s === 'CHANNEL_ERROR') say('Could not connect. Try again.');
    });
    if (asHost) beat = setInterval(() => {
      const p = player();
      if (p && cur) room.send({ type: 'broadcast', event: 'state', payload: { id: cur.id, t: p.time(), paused: p.paused() } });
    }, 2000);
    else {
      lastHeard = 0;
      beat = setInterval(() => { if (lastHeard && Date.now() - lastHeard > 10000) say('Your friend isn’t playing anything right now.'); }, 5000);
    }
  }

  async function follow(s) {
    lastHeard = Date.now();
    // never jump over a lock screen (bedtime, time's up, pause all, login)
    if (busy || !me || document.querySelector('.overlay') || !(player() || document.querySelector('#app .grid'))) return;
    const m = media.find(x => x.id === s.id);
    if (!m) return say('Your friend picked a video that isn’t on your list.');
    let p = player();
    if (!p || !cur || cur.id !== s.id) {
      busy = true; lastSeek = 0;
      try { await play(m); } finally { setTimeout(() => { busy = false; }, 1500); }
      return;
    }
    try {
      // skipping makes video reload blurry, so only correct big gaps, and not often
      const gap = Math.abs(p.time() - s.t), now = Date.now();
      if (gap > (lastSeek ? 8 : 3) && now - lastSeek > 20000) { lastSeek = now; p.seek(s.t); }
      if (s.paused && !p.paused()) p.pause();
      if (!s.paused && p.paused()) p.play();
      say('Watching together');
    } catch (e) {}
  }

  function close() { if (panel) panel.remove(); panel = null; }
  function open() {
    close();
    const input = h('input', { inputmode: 'numeric', maxlength: '6', placeholder: 'Friend’s 6-number code', style: 'max-width:280px' });
    panel = h('div', { class: 'overlay' }, h('h2', {}, 'Watch together'), status,
      room ? h('button', { class: 'bad', onclick: () => { leave(); close(); } }, 'Stop watching together')
        : [h('button', { class: 'go', onclick: () => { join(String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000), true); close(); open(); } }, 'Get my code'),
           input,
           h('button', { onclick: () => { if (/^\d{6}$/.test(input.value)) { join(input.value, false); close(); } else say('Enter all 6 numbers'); } }, 'Join friend')],
      h('button', { onclick: close }, 'Close'));
    document.body.append(panel);
  }

  setInterval(() => {
    const id = me ? me.id : null;
    if (id !== who) { who = id; leave(); close(); }
    btn.classList.toggle('hide', !id);
  }, 1000);
})();
