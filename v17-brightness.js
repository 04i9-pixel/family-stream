/* Family Stream v17: video brightness button (added only). Saved per device. */
(function () {
  const levels = [100, 120, 140, 70, 85];
  let level = 100;
  try { level = +localStorage.getItem('fs-bright') || 100; } catch (e) {}
  const css = document.createElement('style');
  document.head.append(css);
  const b = document.createElement('button');
  b.style.cssText = 'position:fixed;right:12px;top:calc(12px + env(safe-area-inset-top));z-index:45';
  function paint() {
    css.textContent = '#app video, #app iframe{filter:brightness(' + level + '%)}';
    b.textContent = '☀️ ' + level + '%';
  }
  b.onclick = () => {
    level = levels[(levels.indexOf(level) + 1) % levels.length];
    try { localStorage.setItem('fs-bright', level); } catch (e) {}
    paint();
  };
  paint();
  document.body.append(b);
  setInterval(() => { b.style.display = document.querySelector('#app video, #app iframe') ? '' : 'none'; }, 500);
})();
