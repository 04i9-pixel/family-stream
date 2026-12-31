/* Family Stream v18: up and down scroll buttons for TV mode and full screen (added only). */
(function () {
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;right:8px;top:50%;transform:translateY(-50%);z-index:39;display:none;flex-direction:column;gap:12px';
  const move = dir => window.scrollBy({ top: dir * window.innerHeight * 0.7, behavior: 'smooth' });
  [['▲', -1, 'Scroll up'], ['▼', 1, 'Scroll down']].forEach(([text, dir, name]) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.setAttribute('aria-label', name);
    b.style.cssText = 'width:56px;height:72px;font-size:1.6rem;padding:0';
    b.onclick = () => move(dir);
    bar.append(b);
  });
  document.body.append(bar);
  setInterval(() => {
    let tv = false;
    try { tv = localStorage.getItem('fs-tv') === 'on'; } catch (e) {}
    const full = document.fullscreenElement || document.webkitFullscreenElement;
    const long = document.documentElement.scrollHeight > window.innerHeight + 40;
    const blocked = document.querySelector('.overlay, .fs-big');
    bar.style.display = (tv || full) && long && !blocked ? 'flex' : 'none';
  }, 500);
})();
