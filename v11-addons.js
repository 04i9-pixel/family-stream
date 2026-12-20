/* Family Stream v11 add-ons. Load after v10-addons.js. Adds code only.
   Calm mode is OFF until you turn it on, so nothing changes visually without your approval. */
(function () {
  const FS = (window.FSAddons = window.FSAddons || {});
  const YT = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/i;
  const YT_HOME = /^(?:https?:)?\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)/i;

  /* ---------- Calm mode: dull, Disney-soft thumbnails, nothing flashy ---------- */
  FS.applyCalmMode = async (sb) => {
    const { data } = await sb.from('app_settings').select('feature_flags').eq('id', 1).maybeSingle();
    if (!data || !data.feature_flags || !data.feature_flags.calm_mode) return;
    const st = document.createElement('style');
    st.textContent =
      'img{filter:saturate(.45) brightness(.88) contrast(.9) sepia(.12)!important;transition:none!important}' +
      '[class*="thumb"],[class*="card"]{box-shadow:none!important}' +
      '*{animation-iteration-count:1!important}' +
      'video{filter:saturate(.9)}';
    document.head.appendChild(st);
    document.querySelectorAll('video').forEach((v) => { v.autoplay = false; v.loop = false; });
  };

  /* ---------- YouTube lock: only approved single videos, nothing else ---------- */
  let profileGetter = () => null, client = null;
  function showEmbed(id) {
    const o = document.createElement('div');
    o.style.cssText = 'position:fixed;inset:0;z-index:99990;background:#0b0f2a;display:flex;flex-direction:column';
    o.innerHTML = '<button style="align-self:flex-end;margin:12px;padding:10px 20px;border:0;border-radius:999px">Close</button>' +
      '<iframe style="flex:1;border:0" sandbox="allow-scripts allow-same-origin allow-presentation" allow="autoplay;encrypted-media" ' +
      'src="https://www.youtube-nocookie.com/embed/' + id + '?rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&disablekb=1&fs=0"></iframe>';
    o.querySelector('button').onclick = () => o.remove();
    document.body.appendChild(o);
  }
  async function handleYouTube(href) {
    const m = YT.exec(href), p = profileGetter();
    if (p && p.is_parent) return false; // parents browse normally
    if (m) {
      const { data } = await client.from('media_items').select('id').ilike('video_url', '%' + m[1] + '%').eq('held', false).limit(1);
      if (data && data.length) { showEmbed(m[1]); return true; }
    }
    if (p) await client.from('creator_requests').insert({ requested_by_profile_id: p.id, kind: 'creator', creator_name: 'YouTube link', channel_or_video_url: href, reason: 'Opened from inside the app' });
    alert('Ask a parent first. We sent them your request.');
    return true;
  }
  FS.lockYouTube = (sb, getProfile) => {
    client = sb; profileGetter = getProfile;
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a || !YT_HOME.test(a.getAttribute('href') || a.href)) return;
      e.preventDefault(); e.stopPropagation();
      handleYouTube(a.href);
    }, true);
    const open = window.open;
    window.open = function (url) { if (url && YT_HOME.test(url)) { handleYouTube(url); return null; } return open.apply(window, arguments); };
  };
})();
