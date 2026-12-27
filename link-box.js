// The paste-a-link box: a YouTube or Spotify song, album or playlist -> play it, save it, or download it.
// Spotify's own audio is protected, so its songs are matched by name on YouTube (the same matching as an import).
(() => {
  const Link = window.PhosphorLink;
  const I18n = window.PhosphorI18n || (() => { const f = (s, ...a) => String(s).replace(/\{(\d)\}/g, (_, i) => (a[i] != null ? a[i] : '')); return { T: (s) => s, Tf: f, Tm: f }; })();
  const $ = (id) => document.getElementById(id);
  let run = 0;       // a newer link makes the answer to an older one void
  let found = null;  // { link, name, cover, tracks, missing }

  function show(state, text) {
    const box = $('link-box-modal');
    box.dataset.state = state;
    $('link-box-status').textContent = text || '';
  }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function render() {
    const { link, name, tracks, missing } = found;
    const one = link.kind === 'track';
    $('link-box-name').textContent = one ? tracks[0].title : name;
    $('link-box-sub').textContent = one ? tracks[0].artist : I18n.Tf('{0} songs', tracks.length) + (missing ? ` · ${I18n.Tf('{0} not found on YouTube', missing)}` : '');
    $('link-box-list').innerHTML = one ? '' : tracks.slice(0, 50).map((t, i) => `<li><span>${i + 1}</span><b>${esc(t.title)}</b><i>${esc(t.artist)}</i></li>`).join('')
      + (tracks.length > 50 ? `<li class="more">${esc(I18n.Tf('and {0} more', tracks.length - 50))}</li>` : '');
    $('btn-link-save').textContent = I18n.T(one ? 'Add to favorites' : 'Save playlist');
    $('btn-link-whole').hidden = !link.list;
    show('ready', link.service === 'spotify' ? I18n.T('Matched on YouTube. Check the list before you download: a few matches can be wrong.') : '');
  }

  const LINK_ERRORS = {
    spotify_forbidden: 'This Spotify link is private or blocked. Make the playlist public, or import it in Settings with your account.',
    spotify_not_found: "Spotify doesn't know this link",
    spotify_rate_limited: 'Spotify is busy. Wait a minute and try again.',
    spotify_incomplete: 'Spotify only shows part of this long playlist. Connect your account in Settings → Import to get all of it.',
  };
  async function read(link) {
    const C = window.PhosphorCore;
    const mine = ++run;
    found = null;
    if (navigator.onLine === false) { show('error', I18n.T('You are offline')); return; }
    show('busy', I18n.T('Reading the link…'));
    try {
      const res = await fetch(`${C.base()}/api/${link.service === 'spotify' ? 'spotify-import' : 'playlist-import'}?url=${encodeURIComponent(link.url)}`);
      const data = await res.json().catch(() => ({}));
      if (mine !== run) return;
      if (!res.ok || !data.success || !Array.isArray(data.tracks) || !data.tracks.length) throw Object.assign(new Error('x'), { shown: LINK_ERRORS[data.code] || "Couldn't read this link. Is it public, and still there?" });
      let tracks = data.tracks;
      if (link.service === 'spotify') {
        const total = tracks.length;
        tracks = await C.matchTracks(data.tracks, (n) => { if (mine === run) show('busy', I18n.Tf('Finding songs on YouTube: {0} of {1}', n, total)); });
        if (mine !== run) return;
        if (!tracks.length) throw Object.assign(new Error('x'), { shown: 'None of these songs were found on YouTube' });
      }
      found = { link, name: data.name || I18n.T('Playlist'), cover: data.cover || '', tracks, missing: data.tracks.length - tracks.length };
      render();
    } catch (e) {
      if (mine === run) show('error', I18n.T(e.shown || "Couldn't reach the service. Check your connection and try again."));
    }
  }
  function submit() {
    const link = Link.parseMusicLink($('link-box-input').value);
    if (!link) { run++; found = null; show('error', I18n.T('Paste a YouTube or Spotify link to a song, album or playlist')); return; }
    read(link);
  }
  function open(text) {
    const C = window.PhosphorCore;
    if (!C) return;
    run++;
    found = null;
    $('link-box-input').value = text || '';
    show('empty', '');
    C.openModal($('link-box-modal'));
    if (text) submit(); else setTimeout(() => $('link-box-input').focus(), 220);
  }
  function close() { run++; window.PhosphorCore.closeModal($('link-box-modal')); }

  function mount() {
    const C = window.PhosphorCore;
    const box = $('link-box-modal');
    if (!box) return;
    document.querySelectorAll('[data-open-link-box]').forEach((b) => b.addEventListener('click', () => open()));
    $('btn-link-close').addEventListener('click', close);
    box.addEventListener('click', (e) => { if (e.target === box) close(); });
    $('link-box-form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    $('link-box-input').addEventListener('paste', () => setTimeout(() => { if (Link.parseMusicLink($('link-box-input').value)) submit(); }, 0));
    $('btn-link-play').addEventListener('click', () => {
      if (!found) return;
      if (found.link.kind === 'track') C.playWithAutoplay(found.tracks[0]); else C.playTrack(found.tracks[0], found.tracks, 0);
      close();
    });
    $('btn-link-save').addEventListener('click', () => {
      if (!found) return;
      if (found.link.kind === 'track') {
        if (!C.isFavorite(found.tracks[0])) C.toggleFavorite(found.tracks[0]);
        C.toast(I18n.Tm('Added to favorites'), 'success');
      } else {
        C.importPlaylist(found.name, found.tracks, { cover: found.cover });
        C.toast(I18n.Tm('Saved “{0}”', found.name), 'success');
      }
      close();
    });
    $('btn-link-download').addEventListener('click', () => {
      if (!found) return;
      const f = found;
      close();
      if (f.link.kind === 'track') C.download(f.tracks[0]); else C.downloadAll({ name: f.name, tracks: f.tracks });
    });
    $('btn-link-whole').addEventListener('click', () => {
      if (!found || !found.link.list) return;
      const l = Link.youtubeList(found.link.list);
      $('link-box-input').value = l.url;
      read(l);
    });
    // a link pasted into the search box opens here instead of being searched as words
    const search = $('search-input');
    if (search) search.addEventListener('paste', (e) => {
      const text = (e.clipboardData && e.clipboardData.getData('text')) || '';
      if (!Link.parseMusicLink(text)) return;
      e.preventDefault();
      open(text.trim());
    });
  }
  if (window.PhosphorCore) mount(); else window.addEventListener('phosphor:ready', mount, { once: true });
  window.PhosphorLinkBox = { open };
})();
