/* Family Stream v14: full screen video button (added only). */
(function () {
  const css = document.createElement('style');
  css.textContent = '.fs-big{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;height:100dvh!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;aspect-ratio:auto!important;background:#000!important;z-index:41!important}' +
    '.fs-big video,.fs-big iframe{width:100%!important;height:100%!important;max-height:none!important;object-fit:contain;border-radius:0!important}';
  document.head.append(css);
  const b = document.createElement('button');
  b.style.cssText = 'position:fixed;left:4px;bottom:calc(4px + env(safe-area-inset-bottom));z-index:45;display:none;width:36px;height:36px;min-width:0;min-height:0;padding:0;margin:0;font-size:18px;line-height:36px;border-radius:50%;opacity:.8';
  let box = null;
  const el = document.documentElement;
  const full = () => document.fullscreenElement || document.webkitFullscreenElement;
  const label = () => { b.textContent = box ? '✕' : '⛶'; b.setAttribute('aria-label', box ? 'Exit full screen' : 'Full screen'); };
  function exit() {
    if (!box) return;
    box.classList.remove('fs-big');
    box = null;
    const x = document.exitFullscreen || document.webkitExitFullscreen;
    if (full() && x) { try { const r = x.call(document); if (r && r.catch) r.catch(() => {}); } catch (e) {} }
    label();
  }
  b.onclick = () => {
    if (box) return exit();
    const v = document.querySelector('#app video, #app iframe');
    if (!v) return;
    box = v.parentElement;
    box.classList.add('fs-big');
    // also hide the browser bars where the browser allows it
    const f = el.requestFullscreen || el.webkitRequestFullscreen;
    if (f) { try { const r = f.call(el); if (r && r.catch) r.catch(() => {}); } catch (e) {} }
    label();
  };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') exit(); });
  label();
  document.body.append(b);
  setInterval(() => {
    if (box && !box.isConnected) exit();
    // never cover a lock screen (bedtime, time's up, pause all)
    if (box && document.querySelector('.overlay')) exit();
    b.style.display = document.querySelector('#app video, #app iframe') && !document.querySelector('.overlay') ? '' : 'none';
  }, 500);
})();
