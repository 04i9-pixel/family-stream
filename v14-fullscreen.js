/* Family Stream v14: TV full screen (added only, no look changes).
   Turn on for one device: open the site with ?tv=on   (off: ?tv=off) */
(function () {
  try {
    const q = new URLSearchParams(location.search).get('tv');
    if (q) localStorage.setItem('fs-tv', q);
    if (localStorage.getItem('fs-tv') !== 'on') return;
  } catch (e) { if (!/[?&]tv=on/.test(location.search)) return; }
  const el = document.documentElement;
  const go = () => {
    if (document.fullscreenElement || document.webkitFullscreenElement) return;
    const f = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!f) return;
    try { const r = f.call(el); if (r && r.catch) r.catch(() => {}); } catch (e) {}
  };
  document.addEventListener('click', go, true);
  document.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }, true);
})();
