// Files → Recently added: every song that came onto this device lately, whichever app saved it, newest first.
// Also tells download-match.js which songs this device has (deviceSongs).
(() => {
  const I18n = window.PhosphorI18n || (() => { const f = (s, ...a) => String(s).replace(/\{(\d)\}/g, (_, i) => (a[i] != null ? a[i] : '')); return { T: (s) => s, Tf: f, Tm: f }; })();
  const T = (s) => I18n.T(s), Tf = (s, ...a) => I18n.Tf(s, ...a);
  const $ = (id) => document.getElementById(id);
  const C = () => window.PhosphorCore;
  const PERIODS = [1, 3, 7, 15, 30, 0]; // days; 0: everything
  const KEY = 'phosphor_dl_recent_days';
  const label = (d) => (d === 0 ? T('All') : d === 1 ? T('1 day') : Tf('{0} days', d));
  const chips = (on) => PERIODS.map((d) => `<button type="button" class="day-chip${d === on ? ' active' : ''}" data-days="${d}" aria-pressed="${d === on}">${label(d)}</button>`).join('');
  const get = (p) => fetch(`${C().base()}${p}`).then((r) => r.json());
  const watch = (id) => `https://www.youtube.com/watch?v=${id}`;
  const cover = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

  // the files of this device: { play: how the app plays it, id: its YouTube video or '', added: when it came, ms }
  async function files() {
    const phone = window.PhosphorDeviceMusic && window.PhosphorDeviceMusic.downloads ? await window.PhosphorDeviceMusic.downloads().catch(() => null) : null;
    const [library, saved] = await Promise.all([get('/api/library').catch(() => []), get('/api/device-songs')]);
    if (!saved || !saved.success) throw new Error('device-songs failed');
    const ledger = (() => { try { return JSON.parse(localStorage.getItem('phosphor_downloads') || '[]'); } catch (e) { return []; } })();
    const nameOf = (a, t) => `${a} - ${t}`.toLowerCase().replace(/[<>:"/\\|?*]/g, '').replace(/\s+/g, ' ').trim();
    const known = new Map((Array.isArray(ledger) ? ledger : []).map((t) => [nameOf(t.artist || 'unknown artist', t.title), t]));
    const out = [];
    const names = new Set();
    for (const t of Array.isArray(library) ? library : []) {
      const { fileAdded, yt, name, ...play } = t;
      if (name) names.add(name.toLowerCase());
      if (yt) play.yt = yt; // see forPlaylist in app.js
      out.push({ play, id: yt || '', added: Number(fileAdded) || 0 });
    }
    for (const f of saved.songs) {
      if (names.has(f.file.toLowerCase()) || names.has(f.file.replace(/\.[^.]+$/, '').toLowerCase())) continue; // in a chosen folder too
      const p = (phone && phone.get(f.file)) || {};
      const k = known.get(f.file.replace(/\.[^.]+$/, '').toLowerCase()) || {};
      const id = f.id || p.id || (/^[\w-]{11}$/.test(k.id || '') ? k.id : '');
      const title = f.title, artist = f.artist;
      out.push({ id, added: p.added || f.added, play: {
        id: id || `dl_${f.file.replace(/[^\w-]+/g, '_').slice(0, 80)}`, title, artist, platform: 'youtube', duration: f.duration || p.duration || k.duration || 0,
        url: id ? watch(id) : '', thumbnail: id ? cover(id) : '', ...(f.album ? { album: f.album } : {}), ...(id ? {} : { searchQuery: `${artist ? `${artist} - ` : ''}${title}` }),
      } });
    }
    return out.sort((a, b) => b.added - a.added);
  }
  async function deviceSongs() {
    return (await files()).map(({ play, id, added }) => ({ id, url: id ? watch(id) : '', thumbnail: id ? cover(id) : '', title: play.title, artist: /^unknown artist$/i.test(play.artist || '') ? '' : play.artist, duration: play.duration, platform: 'youtube', added, have: true }));
  }

  // ---------- the page ----------
  let on = false;
  let list = null;
  let days = (() => { const v = localStorage.getItem(KEY); return v !== null && PERIODS.includes(Number(v)) ? Number(v) : 7; })();
  const total = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = Math.round(s) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(x).padStart(2, '0')}`; };
  let shown = [];
  function draw() {
    if (!on) return;
    $('recent-chips').innerHTML = chips(days);
    if (!list) return;
    const q = $('local-search-input').value.trim();
    const since = days ? Date.now() - days * 864e5 : 0;
    shown = list.filter((f) => f.added >= since).map((f) => f.play).filter((t) => !q || C().matches(t, q));
    const secs = shown.reduce((n, t) => n + (Number(t.duration) || 0), 0);
    $('recent-total').textContent = `${shown.length === 1 ? T('1 song') : Tf('{0} songs', shown.length)}${secs ? `, ${total(secs)}` : ''}`;
    for (const id of ['btn-recent-play', 'btn-recent-shuffle']) $(id).disabled = !shown.length;
    if (shown.length) C().renderTracks($('recent-tracks-list'), shown, 'recent');
    else { $('recent-tracks-list').style.paddingTop = $('recent-tracks-list').style.paddingBottom = '0px'; $('recent-tracks-list').innerHTML = `<div class="empty-hint">${T(q ? 'No matching songs' : days ? 'No songs added in this period' : 'No songs on this device yet')}</div>`; }
  }
  let run = 0;
  async function load() {
    const mine = ++run;
    try { const l = await files(); if (mine === run) list = l; } catch (e) { if (mine !== run) return; list = list || []; C().toast(I18n.Tm("Couldn't read the songs on this device"), 'error'); }
    draw();
  }
  function show(recent) {
    on = recent;
    $('view-local').classList.toggle('is-recent', on);
    for (const b of document.querySelectorAll('#files-tabs button')) { const a = (b.dataset.tab === 'recent') === on; if (!b.dataset.tab) continue; b.classList.toggle('active', a); b.setAttribute('aria-pressed', a); }
    if (on) { draw(); load(); } else C().refreshLibrary();
  }
  function mount() {
    const view = $('view-local');
    if (!view) return;
    $('files-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab === 'recent'); });
    $('recent-chips').addEventListener('click', (e) => { const b = e.target.closest('[data-days]'); if (!b) return; days = Number(b.dataset.days); try { localStorage.setItem(KEY, days); } catch (x) {} draw(); });
    $('btn-recent-play').addEventListener('click', () => { if (shown.length) C().playTrack(shown[0], shown, 0); });
    $('btn-recent-shuffle').addEventListener('click', () => {
      const l = shown.slice();
      for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
      if (l.length) C().playTrack(l[0], l, 0);
    });
    $('local-search-input').addEventListener('input', draw);
    const again = () => { if (on && view.classList.contains('active')) load(); };
    window.addEventListener('phosphor:library', again);
    const nav = $('nav-local');
    if (nav) nav.addEventListener('click', () => setTimeout(again, 50));
  }
  window.PhosphorRecent = { PERIODS, chips, deviceSongs, show, tracks: async () => (await files()).map((f) => f.play) };
  if (window.PhosphorCore) mount(); else window.addEventListener('phosphor:ready', mount, { once: true });
})();
