/* Family Stream v17: brightness slider and TV mode switch (added only). Saved per device. */
(function () {
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const make = (tag, css, text) => { const el = document.createElement(tag); el.style.cssText = css; if (text) el.textContent = text; return el; };

  // TV mode switch
  const tvOn = get('fs-tv') === 'on';
  const tv = make('button', 'position:fixed;left:12px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:45', '📺 TV mode: ' + (tvOn ? 'On' : 'Off'));
  tv.onclick = () => { set('fs-tv', tvOn ? 'off' : 'on'); location.replace(location.pathname); };

  // brightness: at 100% the video is left completely untouched
  let level = +get('fs-bright') || 100;
  const css = document.createElement('style');
  document.head.append(css);
  const b = make('button', 'position:fixed;right:12px;top:calc(12px + env(safe-area-inset-top));z-index:45');
  const panel = make('div', 'position:fixed;right:12px;top:calc(72px + env(safe-area-inset-top));z-index:46;display:none;padding:12px;border-radius:12px;background:#12303a;color:#fff');
  const slider = make('input', 'width:220px');
  Object.assign(slider, { type: 'range', min: 40, max: 160, step: 5, value: level });
  slider.setAttribute('aria-label', 'Brightness');
  panel.append(slider);

  function paint() {
    b.textContent = '☀️ ' + level + '%';
    css.textContent = level > 100 ? '#app video, #app iframe{filter:brightness(' + level + '%)}' : '';
    document.querySelectorAll('#app video, #app iframe').forEach(v => {
      const box = v.parentElement;
      let d = box.querySelector(':scope > .fs-dim');
      if (level >= 100) { if (d) d.remove(); return; }
      if (!d) {
        if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
        d = make('div', 'position:absolute;inset:0;background:#000;pointer-events:none;z-index:15');
        d.className = 'fs-dim';
        box.append(d);
      }
      d.style.opacity = (100 - level) / 100;
    });
  }

  slider.oninput = () => { level = +slider.value; set('fs-bright', level); paint(); };
  b.onclick = () => { const open = panel.style.display === 'none'; panel.style.display = open ? 'block' : 'none'; if (open) slider.focus(); };
  // keep arrow keys on the slider from also skipping the video
  window.addEventListener('keydown', e => { if (document.activeElement === slider && /^Arrow/.test(e.key)) e.stopPropagation(); }, true);

  document.body.append(tv, b, panel);
  setInterval(() => {
    const playing = !!document.querySelector('#app video, #app iframe');
    b.style.display = playing ? '' : 'none';
    tv.style.display = playing || document.querySelector('.overlay') ? 'none' : '';
    if (!playing) panel.style.display = 'none';
    paint();
  }, 500);
})();
