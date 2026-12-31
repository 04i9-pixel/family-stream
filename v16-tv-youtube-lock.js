/* Family Stream v16: TV YouTube lock (added only; only when TV mode is on: ?tv=on).
   A shield covers the YouTube player so nothing inside it can be clicked.
   Press on the video to play or pause; left and right arrows skip 10 seconds. */
(function () {
  let tv = /[?&]tv=on/.test(location.search);
  try { const q = new URLSearchParams(location.search).get('tv'); if (q) localStorage.setItem('fs-tv', q); tv = localStorage.getItem('fs-tv') === 'on'; } catch (e) {}
  if (!tv) return;

  const yt = () => window.__yt;
  const toggle = () => { try { yt().getPlayerState() === 1 ? yt().pauseVideo() : yt().playVideo(); } catch (e) {} };
  const skip = s => { try { yt().seekTo(yt().getCurrentTime() + s, true); } catch (e) {} };

  function shield(f) {
    f.tabIndex = -1;
    // with the bar open, the sandbox is what stops links from opening YouTube
    f.setAttribute('allowfullscreen', '');
    if (!f.hasAttribute('sandbox')) {
      f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
      f.setAttribute('allow', 'autoplay; encrypted-media; fullscreen');
      f.src = f.src;
    }
    const box = f.parentElement;
    if (!box || box.querySelector(':scope > .fs-shield')) return;
    if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
    const s = document.createElement('button');
    s.className = 'fs-shield';
    s.setAttribute('aria-label', 'Play or pause');
    s.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;margin:0;border:0;border-radius:0;background:transparent;z-index:20';
    s.onclick = toggle;
    // leave YouTube's bottom control bar open, so its full screen button works
    s.style.clipPath = 'polygon(0 0,100% 0,100% calc(100% - 56px),0 calc(100% - 56px))';
    box.append(s);
    s.focus();
  }

  setInterval(() => {
    document.querySelectorAll('#app iframe[src*="youtube"]').forEach(shield);
    const s = document.querySelector('#app .fs-shield');
    if (!s) return;
    let ended = false;
    try { ended = yt().getPlayerState() === 0; } catch (e) {}
    // cover YouTube's end-of-video suggestions
    s.style.background = ended ? '#000' : 'transparent';
  }, 300);

  document.addEventListener('keydown', e => {
    if (!document.querySelector('#app .fs-shield') || document.querySelector('.overlay')) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); skip(-10); }
    if (e.key === 'ArrowRight') { e.preventDefault(); skip(10); }
    if (e.key === 'MediaPlayPause') { e.preventDefault(); toggle(); }
  }, true);
})();
