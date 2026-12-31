/* Family Stream v21: parent dashboard in four categories (added only; nothing removed). */
(function () {
  const CATS = [['now', '📺 Watching'], ['kids', '👨‍👩‍👧 Kids'], ['videos', '🎬 Videos'], ['settings', '⚙️ Settings'], ['all', '📋 Everything']];
  // old tab -> new category
  const MOVE = { devices: 'now', kids: 'kids', requests: 'kids', videos: 'videos', screen: 'videos', features: 'settings', settings: 'settings' };
  const RULES = [
    [/build a feature|feature|look settings|master password|system check|sign-?in|code/i, 'settings'],
    [/device|attention|movie night|watch(ing)? (now|history|report)|pause/i, 'now'],
    [/screening|held|recommend|video|media|creator|youtuber|add anything|podcast|cleanup|shelves/i, 'videos'],
    [/request/i, 'kids'],
  ];
  const catOf = box => {
    if (box.dataset.tab) return MOVE[box.dataset.tab] || 'kids';
    const t = (box.querySelector('h3') || {}).textContent || box.id || '';
    for (const [re, k] of RULES) if (re.test(t)) return k;
    return 'kids';
  };
  const css = document.createElement('style');
  css.textContent = '#v12-tabs{display:none!important}.v21-off{display:none!important}' +
    '#v21-tabs{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin:12px 0}#v21-tabs button{min-height:64px}';
  document.head.append(css);
  let cur = ''; // empty = home screen, nothing open

  function sort() {
    const w = document.querySelector('#app .wrap'), bar = w && w.querySelector('.bar');
    if (!bar || !bar.textContent.includes('Parent dashboard')) { cur = ''; return; }
    try { sessionStorage.setItem('fs-v12-tab', 'all'); } catch (e) {} // let the old tabs show everything
    let row = document.getElementById('v21-tabs');
    if (!row) {
      row = h('div', { id: 'v21-tabs' }, CATS.map(([k, label]) => h('button', { 'data-cat': k, onclick: () => { cur = cur === k ? '' : k; sort(); window.scrollTo(0, 0); } }, label)));
      bar.after(row);
    }
    row.querySelectorAll('button').forEach(b => { const want = b.dataset.cat === cur ? 'go' : ''; if (b.className !== want) b.className = want; });
    w.querySelectorAll(':scope > .box, :scope > .fs-now, :scope > .fs-out').forEach(el => {
      const cat = el.classList.contains('fs-now') ? 'now' : el.classList.contains('fs-out') ? 'settings' : catOf(el);
      el.classList.toggle('v21-off', cur !== 'all' && cat !== cur);
    });
  }
  setInterval(sort, 300);
})();
