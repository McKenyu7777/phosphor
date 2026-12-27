// Android: add whole folders of songs that are already on the phone, like Musicolet does. Android's media index
// lists them (DeviceMusicPlugin.java); nothing is copied, and chosen folders are looked at again whenever the app
// starts or My files opens, so new songs show up and deleted ones go.
(function (root) {
  const SHORTEST = 30; // seconds: voice messages and sound effects stay out
  const isSong = (s) => s && s.path && !(Number(s.duration) > 0 && Number(s.duration) < SHORTEST); // 0: Android doesn't know
  const dirOf = (p) => String(p || '').replace(/\/[^/]*$/, '');
  // "/storage/emulated/0/Music/OPM" -> "Music/OPM"; "/storage/1A2B-3C4D/Songs" -> "SD card/Songs"
  const shown = (dir) => dir.replace(/^\/storage\/emulated\/\d+\/?/, '').replace(/^\/storage\/[^/]+\/?/, 'SD card/').replace(/\/$/, '') || 'Phone storage';

  // the folders with songs in them, biggest first
  function folders(songs) {
    const by = new Map();
    for (const s of songs || []) {
      if (!isSong(s)) continue;
      const dir = dirOf(s.path);
      by.set(dir, (by.get(dir) || 0) + 1);
    }
    return [...by].map(([dir, count]) => ({ dir, name: shown(dir), count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }
  // the songs of the chosen folders, as /api/library-scan takes them
  function songsIn(songs, dirs) {
    const want = new Set(dirs);
    return (songs || []).filter((s) => isSong(s) && want.has(dirOf(s.path))).map((s) => {
      const file = s.path.slice(s.path.lastIndexOf('/') + 1);
      const name = file.replace(/\.[^.]+$/, '');
      // without tags Android gives the file's name as the title: "Artist - Song" says who it is
      const m = !s.artist && /^(?:\d{1,3}[.\s-]+)?(.+?)\s+-\s+(.+)$/.exec(name);
      return {
        uri: s.uri, path: s.path, ...(s.yt ? { yt: s.yt } : {}), size: Number(s.size) || 0, ext: (/\.([a-z0-9]{1,5})$/i.exec(file) || [])[1] || '',
        title: m ? m[2] : s.title || name, artist: m ? m[1] : s.artist || 'Unknown artist', album: s.album || '', duration: Math.round(Number(s.duration) || 0), added: Number(s.added) || 0,
      };
    });
  }
  const api = { folders, songsIn, shown };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.PhosphorDeviceMusic = api;

  const KEY = 'phosphor_dl_music_folders'; // this device's own: not in backups, not synced
  const plugin = () => root.__phosphorDevice;
  const I18n = root.PhosphorI18n || (() => { const f = (s, ...a) => String(s).replace(/\{(\d)\}/g, (_, i) => (a[i] != null ? a[i] : '')); return { T: (s) => s, Tf: f, Tm: f }; })();
  const T = (s) => I18n.T(s), Tf = (s, ...a) => I18n.Tf(s, ...a);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const chosen = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  let last = 0;

  // which YouTube video each file was saved from: read from the file once (DeviceMusicPlugin.links), then remembered
  const LINKS = 'phosphor_dl_links';
  let links = null;
  const linkKey = (s) => `${s.path}:${s.size}`;
  const learnt = () => { if (!links) { try { links = JSON.parse(localStorage.getItem(LINKS) || '{}') || {}; } catch (e) { links = {}; } } return links; };
  const withLinks = (list) => list.map((s) => { const yt = s && learnt()[linkKey(s)]; return yt ? { ...s, yt } : s; });
  // -> true when a video was found that wasn't known
  async function learn(list) {
    const todo = list.filter((s) => s && s.path && !(linkKey(s) in learnt()));
    let found = false;
    for (let i = 0; i < todo.length; i += 100) {
      const part = todo.slice(i, i + 100);
      const got = await plugin().links({ uris: part.map((s) => s.uri) });
      part.forEach((s) => { const yt = (got.ids || {})[s.uri] || ''; links[linkKey(s)] = yt; if (yt) found = true; });
    }
    if (todo.length) try { localStorage.setItem(LINKS, JSON.stringify(links)); } catch (e) {}
    return found;
  }
  // the songs Phosphor saved in Music/Phosphor: file name -> { id, added, duration }, or null without permission
  api.downloads = async () => {
    if (!plugin() || !plugin().links) return null;
    const got = await plugin().list({ ask: false });
    if (!got.granted) return null;
    const dirs = new Set(chosen());
    const all = got.songs || [];
    if (await learn(all.filter((s) => s.path && (dirs.has(dirOf(s.path)) || /\/Phosphor$/.test(dirOf(s.path))))) && dirs.size) await save(all, [...dirs]);
    return new Map(withLinks(all).filter((s) => s.path && /\/Phosphor$/.test(dirOf(s.path))).map((s) => [s.path.slice(s.path.lastIndexOf('/') + 1), { id: s.yt || '', added: (Number(s.added) || 0) * 1000, duration: Number(s.duration) || 0 }]));
  };

  async function save(songs, dirs, picked) {
    const C = root.PhosphorCore;
    const res = await fetch(`${C.base()}/api/library-scan`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: songsIn(withLinks(songs), dirs), picked: !!picked }) });
    const d = await res.json();
    if (!d.success) throw new Error(d.error || 'scan failed');
    if (d.added || d.removed || picked) C.refreshLibrary();
    return d;
  }
  // quiet: no permission question, and only a word when something new was found
  async function rescan() {
    const dirs = chosen();
    if (!dirs.length || !plugin() || Date.now() - last < 60000) return;
    last = Date.now();
    try {
      const got = await plugin().list({ ask: false });
      if (!got.granted) return;
      const d = await save(got.songs, dirs);
      if (d.added) root.PhosphorCore.toast(d.added === 1 ? I18n.Tm('1 new song found') : I18n.Tm('{0} new songs found', d.added), 'info');
    } catch (e) { console.warn('[device music]', e && e.message); }
  }

  let songs = [];
  async function open() {
    const C = root.PhosphorCore;
    const box = document.getElementById('device-music-modal');
    const body = box.querySelector('.dm-body');
    const go = box.querySelector('.dm-add');
    go.hidden = true;
    body.innerHTML = `<p>${esc(T('Looking for music on this phone…'))}</p>`;
    C.openModal(box);
    let got;
    try { got = await plugin().list({ ask: true }); } catch (e) { body.innerHTML = `<p class="dl-error">${esc(T('Couldn’t read the music on this phone. Close this and try again.'))}</p>`; return; }
    if (!got.granted) { body.innerHTML = `<p>${esc(T('Phosphor needs permission to see your music. Allow “Music and audio” (or “Files”) for Phosphor in Android’s settings, then try again.'))}</p>`; return; }
    songs = got.songs || [];
    const list = folders(songs);
    if (!list.length) { body.innerHTML = `<p>${esc(T('No songs found on this phone.'))}</p>`; return; }
    const had = new Set(chosen());
    body.innerHTML = `<label class="dm-row dm-all"><input type="checkbox"><b>${esc(T('All folders'))}</b><span>${list.reduce((n, f) => n + f.count, 0)}</span></label>`
      + list.map((f, i) => `<label class="dm-row"><input type="checkbox" data-i="${i}"${had.has(f.dir) ? ' checked' : ''}><b>${esc(f.name)}</b><span>${f.count}</span></label>`).join('');
    const boxes = [...body.querySelectorAll('input[data-i]')];
    const all = body.querySelector('.dm-all input');
    const count = () => {
      const on = boxes.filter((b) => b.checked);
      const n = on.reduce((x, b) => x + list[b.dataset.i].count, 0);
      all.checked = on.length === boxes.length;
      all.indeterminate = on.length > 0 && on.length < boxes.length;
      go.hidden = !on.length && !had.size;
      go.textContent = on.length ? Tf('Add {0} songs', n) : T('Remove all folders');
    };
    all.addEventListener('change', () => { boxes.forEach((b) => { b.checked = all.checked; }); count(); });
    boxes.forEach((b) => b.addEventListener('change', count));
    count();
    go.onclick = async () => {
      const dirs = boxes.filter((b) => b.checked).map((b) => list[b.dataset.i].dir);
      go.disabled = true;
      try {
        const d = await save(songs, dirs, true);
        localStorage.setItem(KEY, JSON.stringify(dirs));
        C.toast(dirs.length ? I18n.Tm('{0} songs from your phone are in My files', d.total) : I18n.Tm('Folders removed'), 'success');
        C.closeModal(box);
      } catch (e) { C.toast(I18n.Tm('Could not add these folders. Try again.'), 'error'); }
      go.disabled = false;
    };
  }

  function mount() {
    const btn = document.getElementById('btn-add-local-folder');
    if (!plugin() || !btn) return;
    const box = document.createElement('div');
    box.className = 'modal-backdrop hidden';
    box.id = 'device-music-modal';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML = `<div class="settings-card vfd-dialog"><div class="vfd-dialog-head"><h2>${esc(T('Music on this phone'))}</h2><button type="button" class="btn-icon-pill dm-close" aria-label="${esc(T('Close'))}">&times;</button></div><div class="dm-body"></div><div class="dl-row"><button type="button" class="btn-pill-primary dm-add" hidden></button></div></div>`;
    document.body.append(box);
    box.querySelector('.dm-close').addEventListener('click', () => root.PhosphorCore.closeModal(box));
    btn.hidden = false;
    btn.classList.replace('btn-outline-pill', 'btn-pill-primary');
    const files = document.getElementById('btn-add-local-files');
    if (files) files.classList.replace('btn-pill-primary', 'btn-outline-pill');
    btn.addEventListener('click', open);
    // the empty page offers the folders too, not one file at a time
    document.addEventListener('click', (e) => { if (e.target.closest('#btn-add-local-files-empty')) { e.preventDefault(); e.stopImmediatePropagation(); open(); } }, true);
    const nav = document.getElementById('nav-local');
    if (nav) nav.addEventListener('click', () => setTimeout(rescan, 300));
    setTimeout(rescan, 4000);
  }
  if (root.PhosphorCore) mount(); else root.addEventListener('phosphor:ready', mount, { once: true });
})(typeof window !== 'undefined' ? window : globalThis);
