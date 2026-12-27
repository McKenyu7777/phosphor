// "Add songs" on a playlist: tick any number of songs from this device, Liked or History and add them in one go.
(() => {
  const I18n = window.PhosphorI18n || (() => { const f = (s, ...a) => String(s).replace(/\{(\d)\}/g, (_, i) => (a[i] != null ? a[i] : '')); return { T: (s) => s, Tf: f, Tm: f }; })();
  const T = (s) => I18n.T(s), Tf = (s, ...a) => I18n.Tf(s, ...a);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const C = () => window.PhosphorCore;
  const STEP = 80;
  const SOURCES = { device: 'On this device', liked: 'Liked', history: 'History' };
  let list = null; // the playlist
  let source = 'device';
  let songs = []; // what the source holds
  let shown = []; // of those, what the search leaves
  let drawn = 0;
  let run = 0;
  const picked = new Map(); // key -> track, in the order they were ticked
  const keyOf = (t) => String(t.id || t.url || `${t.artist}|${t.title}`);
  const isIn = (t) => (list.tracks || []).some((x) => C().isSameTrack(x, t));

  function rowHtml(t, i) {
    const there = isIn(t);
    const art = C().thumb(t) || '';
    return `<li><label class="songpick-row${there ? ' songpick-there' : ''}"><input type="checkbox" data-i="${i}"${there ? ' checked disabled' : picked.has(keyOf(t)) ? ' checked' : ''}><img alt="" loading="lazy" decoding="async"${art ? ` src="${esc(art)}"` : ''} onerror="this.style.visibility='hidden'"><span><b>${esc(t.title || 'Untitled')}</b><i>${esc(there ? T('Already in this playlist') : t.artist || '')}</i></span></label></li>`;
  }
  function more() {
    if (drawn >= shown.length) return;
    $('songpick-list').insertAdjacentHTML('beforeend', shown.slice(drawn, drawn + STEP).map((t, i) => rowHtml(t, drawn + i)).join(''));
    drawn = Math.min(shown.length, drawn + STEP);
  }
  function button() {
    const n = picked.size;
    const b = $('btn-songpick-add');
    b.disabled = !n;
    b.textContent = !n ? T('Add songs') : n === 1 ? T('Add 1 song') : Tf('Add {0} songs', n);
    const free = shown.filter((t) => !isIn(t));
    const all = $('btn-songpick-all');
    all.hidden = !free.length;
    all.textContent = T(free.length && free.every((t) => picked.has(keyOf(t))) ? 'Clear these' : 'Select all');
  }
  function draw() {
    const q = $('songpick-search').value.trim();
    shown = q ? songs.filter((t) => C().matches(t, q)) : songs;
    drawn = 0;
    $('songpick-list').innerHTML = shown.length ? '' : `<li class="songpick-none">${esc(T(q ? 'No matching songs' : source === 'device' ? 'No songs on this device yet' : source === 'liked' ? 'No liked songs yet' : 'Nothing played yet'))}</li>`;
    $('songpick-list').scrollTop = 0;
    more();
    button();
  }
  async function load() {
    const mine = ++run;
    document.querySelectorAll('#songpick-sources [data-src]').forEach((b) => { const on = b.dataset.src === source; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    let got = [];
    if (source === 'liked') got = C().state.favorites;
    else if (source === 'history') got = C().state.history;
    else {
      $('songpick-list').innerHTML = `<li class="songpick-none">${esc(T('Loading…'))}</li>`;
      got = await window.PhosphorRecent.tracks().catch(() => []);
      if (mine !== run) return;
    }
    const seen = new Set();
    songs = got.filter((t) => t && !seen.has(keyOf(t)) && seen.add(keyOf(t)));
    draw();
  }
  function open(playlist) {
    list = playlist;
    picked.clear();
    $('songpick-title').textContent = Tf('Add songs to {0}', playlist.name);
    $('songpick-search').value = '';
    button();
    C().openModal($('song-picker-modal'));
    load();
  }
  const close = () => { run++; C().closeModal($('song-picker-modal')); };
  function mount() {
    const box = $('song-picker-modal');
    if (!box) return;
    $('songpick-sources').addEventListener('click', (e) => { const b = e.target.closest('[data-src]'); if (b) { source = b.dataset.src; load(); } });
    $('songpick-search').addEventListener('input', draw);
    $('songpick-list').addEventListener('scroll', (e) => { const l = e.currentTarget; if (l.scrollTop + l.clientHeight > l.scrollHeight - 600) more(); }, { passive: true });
    $('songpick-list').addEventListener('change', (e) => { const t = shown[Number(e.target.dataset.i)]; if (!t) return; if (e.target.checked) picked.set(keyOf(t), t); else picked.delete(keyOf(t)); button(); });
    $('btn-songpick-all').addEventListener('click', () => {
      const free = shown.filter((t) => !isIn(t));
      const all = free.every((t) => picked.has(keyOf(t)));
      free.forEach((t) => (all ? picked.delete(keyOf(t)) : picked.set(keyOf(t), t)));
      document.querySelectorAll('#songpick-list input:not(:disabled)').forEach((i) => { i.checked = !all; });
      button();
    });
    $('btn-songpick-add').addEventListener('click', () => { if (!picked.size) return; const l = [...picked.values()], pl = list; close(); C().addSongs(pl.id, l); });
    $('btn-close-songpick').addEventListener('click', close);
    box.addEventListener('click', (e) => { if (e.target === box) close(); });
    $('btn-playlist-add-songs').addEventListener('click', () => { const pl = C().state.playlists.find((p) => p.id === C().state.currentPlaylistId); if (pl) open(pl); });
  }
  if (window.PhosphorCore) mount(); else window.addEventListener('phosphor:ready', mount, { once: true });
  window.PhosphorSongPicker = { open };
})();
