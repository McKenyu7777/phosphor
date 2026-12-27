// The paste-links box: any number of YouTube and Spotify links to songs, albums and playlists -> play, save or
// download them all. Spotify's own audio is protected, so its songs are matched by name on YouTube (the same
// matching as an import).
(() => {
  const Link = window.PhosphorLink;
  const I18n = window.PhosphorI18n || (() => { const f = (s, ...a) => String(s).replace(/\{(\d)\}/g, (_, i) => (a[i] != null ? a[i] : '')); return { T: (s) => s, Tf: f, Tm: f }; })();
  const T = (s) => I18n.T(s), Tf = (s, ...a) => I18n.Tf(s, ...a);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let items = []; // { link, state: 'waiting'|'busy'|'ready'|'error', note, name, cover, tracks, missing }
  // a playlist file (.m3u): songs with a YouTube id are ready, others are looked for on this device, then on YouTube
  async function readFile(item) {
    const C = window.PhosphorCore;
    const mine = run;
    const gone = () => mine !== run || !items.includes(item);
    item.state = 'busy';
    item.note = T('Reading the file…');
    render();
    try {
      const F = window.PhosphorPlaylistFile;
      if (item.file.size > 5e6) throw Object.assign(new Error('x'), { shown: 'This file is too big to be a playlist' });
      const bytes = await item.file.arrayBuffer();
      if (!bytes.byteLength) throw Object.assign(new Error('x'), { shown: 'This file arrived empty. Move it to Downloads on your phone and open it from there.' });
      let text;
      const mark = new Uint8Array(bytes.slice(0, 2)).join();
      if (mark === '255,254' || mark === '254,255') text = new TextDecoder(mark === '255,254' ? 'utf-16le' : 'utf-16be').decode(bytes);
      else try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { text = new TextDecoder('windows-1252').decode(bytes); }
      const list = F.parseM3u(text, item.file.name);
      if (!list.songs.length) throw Object.assign(new Error('x'), { shown: 'No songs found in this file' });
      const found = list.songs.map((s) => (s.id ? { id: s.id, url: s.url, title: s.title, artist: s.artist, duration: s.duration, platform: 'youtube', thumbnail: `https://i.ytimg.com/vi/${s.id}/hqdefault.jpg` } : null));
      const byName = list.songs.map((s, i) => i).filter((i) => !found[i]);
      if (byName.length) {
        const library = await fetch(`${C.base()}/api/library`).then((r) => r.json()).catch(() => []);
        const own = F.fileFinder(Array.isArray(library) ? library : []);
        for (const i of byName) { const t = own(list.songs[i]); if (t) found[i] = { ...t }; }
        const rest = byName.filter((i) => !found[i]);
        let done = 0;
        const lane = async () => {
          for (let i; (i = rest.shift()) != null && !gone();) {
            const s = list.songs[i];
            found[i] = (await C.matchTracks([{ title: s.title, artist: s.artist, duration: s.duration }]).catch(() => []))[0] || null;
            if (gone()) return;
            item.note = Tf('Finding songs on YouTube: {0} of {1}', ++done, done + rest.length);
            render();
          }
        };
        await Promise.all([lane(), lane(), lane()]);
      }
      if (gone()) return;
      const tracks = found.filter(Boolean);
      if (!tracks.length) throw Object.assign(new Error('x'), { shown: 'None of these songs were found on YouTube' });
      Object.assign(item, { state: 'ready', note: '', name: list.name || T('Playlist'), cover: '', tracks, missing: list.songs.length - tracks.length + list.skipped, lost: list.songs.filter((s, i) => !found[i]).map((s) => s.title) });
    } catch (e) {
      if (gone()) return;
      Object.assign(item, { state: 'error', note: T(e.shown || 'Couldn’t read this file') });
    }
    render();
  }
  // Android: the app reads the files itself (DeviceMusicPlugin.java says why). -> files, or null: use the page's picker
  async function pickOnPhone() {
    const device = window.__phosphorDevice;
    if (!device || !device.openFiles) return null;
    let got;
    try { got = await device.openFiles(); } catch (e) { console.warn('[playlist file]', e && e.message); return null; }
    const out = [];
    for (const f of got.files || []) {
      if (f.error) { console.warn('[playlist file]', f.name, f.error); window.PhosphorCore.toast(I18n.Tm('Could not open {0}', f.name), 'error'); continue; }
      const bytes = Uint8Array.from(atob(f.data || ''), (c) => c.charCodeAt(0));
      // some file apps hide the ending from other apps
      const known = /\.(?:m3u8?|json)$/i.test(f.name);
      const m3u = !known && new TextDecoder().decode(bytes.slice(0, 12)).includes('#EXTM3U');
      out.push(new File([bytes], m3u ? `${f.name.replace(/\.[a-z0-9]{2,5}$/i, '')}.m3u` : f.name));
    }
    return out;
  }
  function takeFiles(files) {
    const good = [...files].filter((f) => /\.m3u8?$/i.test(f.name)).slice(0, 50);
    if (good.length < files.length) window.PhosphorCore.toast(I18n.Tm('Only .m3u and .m3u8 playlist files can be opened here'), 'info');
    items.push(...good.map((file) => ({ file, link: { service: 'file', kind: 'playlist', url: `file:${file.name}:${file.size}` }, state: 'waiting', note: '' })));
    render();
    if (good.length) readAll();
  }
  let run = 0;    // closing the box or removing everything makes answers still on their way void
  let reading = false;

  const LINK_ERRORS = {
    spotify_forbidden: 'This Spotify link is private or blocked. Make the playlist public, or import it in Settings with your account.',
    spotify_not_found: "Spotify doesn't know this link",
    spotify_rate_limited: 'Spotify is busy. Wait a minute and try again.',
    spotify_incomplete: 'Spotify only shows part of this long playlist. Connect your account in Settings → Import to get all of it.',
  };
  async function read(item) {
    const C = window.PhosphorCore;
    if (item.file) return readFile(item);
    const { link } = item;
    const mine = run;
    const gone = () => mine !== run || !items.includes(item);
    item.state = 'busy';
    item.note = T('Reading the link…');
    render();
    try {
      if (navigator.onLine === false) throw Object.assign(new Error('x'), { shown: 'You are offline' });
      const res = await fetch(`${C.base()}/api/${link.service === 'spotify' ? 'spotify-import' : 'playlist-import'}?url=${encodeURIComponent(link.url)}`);
      const data = await res.json().catch(() => ({}));
      if (gone()) return;
      if (!res.ok || !data.success || !Array.isArray(data.tracks) || !data.tracks.length) throw Object.assign(new Error('x'), { shown: LINK_ERRORS[data.code] || (link.service === 'youtube' && data.error ? window.PhosphorDownloadList.plainError(data.error) : "Couldn't read this link. Is it public, and still there?") });
      let tracks = data.tracks;
      if (link.service === 'spotify') {
        const total = tracks.length;
        tracks = await C.matchTracks(data.tracks, (n) => { if (!gone()) { item.note = Tf('Finding songs on YouTube: {0} of {1}', n, total); render(); } });
        if (gone()) return;
        if (!tracks.length) throw Object.assign(new Error('x'), { shown: total === 1 ? 'Not found on YouTube' : 'None of these songs were found on YouTube' });
      }
      Object.assign(item, { state: 'ready', note: '', name: data.name || T('Playlist'), cover: data.cover || '', tracks, missing: data.tracks.length - tracks.length });
    } catch (e) {
      if (gone()) return;
      Object.assign(item, { state: 'error', note: T(e.shown || "Couldn't reach the service. Check your connection and try again.") });
    }
    render();
  }
  // two links at a time: a long paste doesn't make Spotify or YouTube refuse
  async function readAll() {
    if (reading) return;
    reading = true;
    const lane = async () => { for (let i; (i = items.find((x) => x.state === 'waiting'));) await read(i); };
    await Promise.all([lane(), lane()]);
    reading = false;
    render();
    if (items.some((x) => x.state === 'waiting')) readAll();
  }

  const ready = () => items.filter((i) => i.state === 'ready');
  function allTracks() {
    const seen = new Set();
    return ready().flatMap((i) => i.tracks).filter((t) => { const k = t.id || t.url || `${t.artist}|${t.title}`; return !seen.has(k) && seen.add(k); });
  }
  const isSong = (i) => i.link.kind === 'track';
  const SERVICE = { youtube: 'YouTube', spotify: 'Spotify' };
  function rowHtml(i, n) {
    const what = i.state === 'ready' ? (isSong(i) ? i.tracks[0].title : i.name) : i.file ? i.file.name : `${SERVICE[i.link.service]} ${T(i.link.kind === 'track' ? 'song' : i.link.kind)}`;
    const sub = i.state === 'ready' ? (isSong(i) ? i.tracks[0].artist : Tf('{0} songs', i.tracks.length) + (i.missing ? `, ${Tf(i.file ? '{0} not found' : '{0} not found on YouTube', i.missing)}${i.lost && i.lost.length ? `: ${i.lost.slice(0, 3).join(', ')}${i.lost.length > 3 ? '…' : ''}` : ''}` : '')) : i.state === 'waiting' ? T('Waiting') : i.note;
    const extra = i.state === 'error' ? `<button type="button" class="btn-outline-pill" data-lb="again" data-n="${n}">${esc(T('Retry'))}</button>`
      : i.state === 'ready' && i.link.list ? `<button type="button" class="btn-outline-pill" data-lb="whole" data-n="${n}">${esc(T('Use whole playlist'))}</button>` : '';
    return `<li class="lb-${i.state}"><div><b>${esc(what)}</b><span>${esc(sub)}</span></div>${extra}<button type="button" class="lb-x" data-lb="drop" data-n="${n}" aria-label="${esc(`${T('Remove')}: ${what}`)}">&times;</button></li>`;
  }
  function render() {
    const box = $('link-box-modal');
    if (!box) return;
    const ok = ready();
    const songs = allTracks();
    const busy = items.filter((i) => i.state === 'busy' || i.state === 'waiting').length;
    box.dataset.state = !items.length ? 'empty' : ok.length ? 'ready' : busy ? 'busy' : 'error';
    let list = items.map(rowHtml).join('');
    // a single playlist or album shows its songs, so wrong matches can be spotted
    if (items.length === 1 && ok.length === 1 && !isSong(ok[0])) list += ok[0].tracks.slice(0, 50).map((t, i) => `<li class="lb-song"><span>${i + 1}</span><b>${esc(t.title)}</b><i>${esc(t.artist)}</i></li>`).join('') + (ok[0].tracks.length > 50 ? `<li class="more">${esc(Tf('and {0} more', ok[0].tracks.length - 50))}</li>` : '');
    const ul = $('link-box-list');
    const top = ul.scrollTop;
    ul.innerHTML = list;
    ul.scrollTop = top;
    $('link-box-status').textContent = busy && items.length > 1 ? Tf('Reading links: {0} of {1} done', items.length - busy, items.length)
      : ok.some((i) => i.link.service === 'spotify') ? T('Spotify songs are matched on YouTube, and a few matches can be wrong. Check before you download.') : '';
    const online = songs.filter((t) => t.platform !== 'local').length; // the rest are files on this device already
    $('btn-link-download').textContent = online > 1 ? Tf('Download {0} songs', online) : T('Download');
    $('btn-link-save').textContent = T(ok.length === 1 && isSong(ok[0]) ? 'Add to favorites' : ok.filter((i) => !isSong(i)).length + (ok.some(isSong) ? 1 : 0) > 1 ? 'Save playlists' : 'Save playlist');
  }

  function take(text) {
    const { links, bad } = Link.parseMusicLinks(text);
    const have = new Set(items.map((i) => i.link.url));
    const fresh = links.filter((l) => !have.has(l.url));
    items.push(...fresh.map((link) => ({ link, state: 'waiting', note: '' })));
    render();
    if (bad.length) window.PhosphorCore.toast(I18n.Tm(bad.length === 1 ? 'Skipped 1 link that isn’t a YouTube or Spotify song, album or playlist' : 'Skipped {0} links that aren’t YouTube or Spotify songs, albums or playlists', bad.length), 'info');
    if (fresh.length) readAll();
    return links.length > 0;
  }
  function submit() {
    const input = $('link-box-input');
    if (take(input.value)) input.value = '';
    else if (!items.length || input.value.trim()) $('link-box-status').textContent = T('Paste YouTube or Spotify links to songs, albums or playlists, one per line');
  }
  function open(text) {
    const C = window.PhosphorCore;
    if (!C) return;
    run++;
    items = [];
    $('link-box-input').value = '';
    render();
    C.openModal($('link-box-modal'));
    if (text) take(text); else setTimeout(() => $('link-box-input').focus(), 220);
  }
  function openFiles(files) { open(' '); takeFiles(files); }
  function close() { run++; items = []; window.PhosphorCore.closeModal($('link-box-modal')); }

  function mount() {
    const C = window.PhosphorCore;
    const box = $('link-box-modal');
    if (!box) return;
    document.querySelectorAll('[data-open-link-box]').forEach((b) => b.addEventListener('click', () => open()));
    $('btn-link-close').addEventListener('click', close);
    $('link-box-form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    const picker = $('link-box-file');
    // Android greys out .m3u files when a type is asked for, so there everything can be picked
    if (document.documentElement.classList.contains('is-mobile')) for (const p of [picker, $('json-playlist-file-input')]) if (p) p.removeAttribute('accept');
    $('btn-link-file').addEventListener('click', async () => { const files = await pickOnPhone(); if (!files) picker.click(); else if (files.length) takeFiles(files); });
    picker.addEventListener('change', () => { const files = [...picker.files]; picker.value = ''; if (files.length) takeFiles(files); });
    const input = $('link-box-input');
    input.addEventListener('paste', () => setTimeout(() => { if (Link.parseMusicLinks(input.value).links.length) submit(); }, 0));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } });
    $('link-box-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-lb]');
      const i = b && items[Number(b.dataset.n)];
      if (!i) return;
      if (b.dataset.lb === 'drop') { items.splice(items.indexOf(i), 1); render(); }
      else if (b.dataset.lb === 'again') { i.state = 'waiting'; render(); readAll(); }
      else if (b.dataset.lb === 'whole') { Object.assign(i, { link: Link.youtubeList(i.link.list), state: 'waiting' }); render(); readAll(); }
    });
    $('btn-link-play').addEventListener('click', () => {
      const songs = allTracks();
      if (!songs.length) return;
      if (songs.length === 1) C.playWithAutoplay(songs[0]); else C.playTrack(songs[0], songs, 0);
      close();
    });
    $('btn-link-save').addEventListener('click', () => {
      const ok = ready();
      if (!ok.length) return;
      const singles = ok.filter(isSong).flatMap((i) => i.tracks);
      const lists = ok.filter((i) => !isSong(i));
      if (!lists.length && singles.length === 1) {
        if (!C.isFavorite(singles[0])) C.toggleFavorite(singles[0]);
        C.toast(I18n.Tm('Added to favorites'), 'success');
      } else {
        if (singles.length) lists.push({ name: T('Pasted songs'), cover: '', tracks: singles });
        lists.forEach((l) => C.importPlaylist(l.name, l.tracks, { cover: l.cover }));
        C.toast(lists.length === 1 ? I18n.Tm('Saved “{0}”', lists[0].name) : I18n.Tm('Saved {0} playlists', lists.length), 'success');
      }
      close();
    });
    $('btn-link-download').addEventListener('click', () => {
      const songs = allTracks();
      const ok = ready();
      if (!songs.length) return;
      const name = ok.length === 1 ? (isSong(ok[0]) ? songs[0].title : ok[0].name) : T('Pasted links');
      close();
      const online = songs.filter((t) => t.platform !== 'local');
      if (!online.length) { C.toast(I18n.Tm('These songs are already on this device'), 'info'); return; }
      C.downloadAll({ name, tracks: online });
    });
    // links pasted into the search box open here instead of being searched as words
    const search = $('search-input');
    if (search) search.addEventListener('paste', (e) => {
      const text = (e.clipboardData && e.clipboardData.getData('text')) || '';
      if (!Link.parseMusicLinks(text).links.length) return;
      e.preventDefault();
      open(text);
    });
  }
  if (window.PhosphorCore) mount(); else window.addEventListener('phosphor:ready', mount, { once: true });
  window.PhosphorLinkBox = { open, openFiles, pickOnPhone };
})();
