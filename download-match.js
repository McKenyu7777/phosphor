// Match downloads between linked devices, by hand: nothing is compared until "Check now" is pressed, and nothing
// downloads until the list was seen and confirmed on the device that will download it. Each device gets its own
// copy; no files are sent. sync.js carries the messages (only between devices that proved the group secret).
(() => {
  const Core = window.PhosphorDownloadMatch;
  const I18n = window.PhosphorI18n || (() => { const f = (s, ...a) => String(s).replace(/\{(\d)\}/g, (_, i) => (a[i] != null ? a[i] : '')); return { T: (s) => s, Tf: f, Tm: f }; })();
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LEDGER = 'phosphor_downloads';
  const WAIT = 20000;
  const stored = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };

  // songs whose download was started here; whether the file is (still) there is checked when it matters
  function note(track) {
    const t = Core.compact(track);
    if (!t) return;
    const l = Core.unique([t, ...stored(LEDGER)]).slice(0, 5000);
    try { localStorage.setItem(LEDGER, JSON.stringify(l)); } catch (e) {}
  }
  // every song this device knows whose file is in its Downloads folder
  async function mine() {
    const C = window.PhosphorCore;
    const known = Core.unique([...stored(LEDGER), ...C.state.favorites, ...C.state.playlists.flatMap((p) => (p && p.tracks) || []), ...C.state.history]);
    if (!known.length) return [];
    const there = await C.downloadedInFolder(known);
    return known.filter((_, i) => there[i]);
  }
  const playable = (l) => l.map((t) => (t.url ? t : /^[\w-]{11}$/.test(t.id) ? { ...t, url: `https://www.youtube.com/watch?v=${t.id}` } : null)).filter(Boolean);

  let phase = 'idle'; // idle | checking | done
  let error = '';
  let asked = 0;
  const waiting = new Map(); // question number -> resolve
  let results = []; // [{ id, name, missingHere, missingThere, silent, sent }]

  const status = () => window.PhosphorSync.status();
  const nameOf = (id) => { const m = status().members[id]; return (m && m.name) || I18n.T('Other device'); };

  async function check() {
    if (phase === 'checking') return;
    const st = status();
    error = '';
    results = [];
    if (!st.group || !st.connected.length) { phase = 'idle'; render(); return; }
    phase = 'checking';
    render();
    try {
      const here = await mine();
      results = await Promise.all(st.connected.map((id) => new Promise((resolve) => {
        const n = `${Date.now()}-${++asked}`;
        const timer = setTimeout(() => { waiting.delete(n); resolve({ id, name: nameOf(id), silent: true }); }, WAIT);
        waiting.set(n, { id, done: (tracks) => { clearTimeout(timer); waiting.delete(n); resolve({ id, name: nameOf(id), ...Core.compareDownloads(here, tracks) }); } });
        window.PhosphorSync.send(id, { t: 'dl-ask', n });
      })));
      phase = 'done';
    } catch (e) {
      phase = 'idle';
      error = I18n.T("Couldn't read this device's Downloads folder. Try again.");
    }
    render();
  }

  // ---------- messages from the other device ----------
  async function onPeer(e) {
    const { id, msg } = e.detail;
    if (msg.t === 'dl-ask') {
      let tracks = [];
      try { tracks = await mine(); } catch (err) { return; } // it hears nothing and says so, instead of "has no downloads"
      window.PhosphorSync.send(id, { t: 'dl-list', n: msg.n, tracks });
    } else if (msg.t === 'dl-list') {
      const w = waiting.get(msg.n);
      if (w && w.id === id) w.done(msg.tracks);
    } else if (msg.t === 'dl-want') {
      const tracks = playable(Core.unique(msg.tracks));
      if (!tracks.length) return;
      offer = { name: nameOf(id), tracks };
      open();
    }
  }
  let offer = null; // songs the other device asks this one to get

  // ---------- the dialog ----------
  const songs = (l) => `<ul class="dl-songs">${l.slice(0, 100).map((t) => `<li><b>${esc(t.title)}</b><i>${esc(t.artist)}</i></li>`).join('')}${l.length > 100 ? `<li class="more">${esc(I18n.Tf('and {0} more', l.length - 100))}</li>` : ''}</ul>`;
  const btn = (act, label, cls = 'btn-pill-primary', i = '') => `<button type="button" class="${cls}" data-dl="${act}" data-i="${i}">${esc(I18n.T(label))}</button>`;
  function render() {
    const box = $('dl-match-body');
    if (!box) return;
    const st = status();
    const parts = [];
    if (offer) {
      parts.push(`<section class="dl-side"><h3>${esc(I18n.Tf('{0} has {1} songs this device doesn’t', offer.name, offer.tracks.length))}</h3>${songs(offer.tracks)}<div class="dl-row">${btn('take-offer', 'Download here')}${btn('drop-offer', 'Not now', 'btn-outline-pill')}</div></section>`);
    } else if (!st.group) {
      parts.push(`<p>${esc(I18n.T('Link your phone and computer first. Then you can compare what each one has downloaded.'))}</p><div class="dl-row">${btn('link', 'Link a device')}</div>`);
    } else if (phase === 'checking') {
      parts.push(`<p class="dl-busy">${esc(I18n.T('Comparing downloads…'))}</p>`);
    } else {
      if (error) parts.push(`<p class="dl-error">${esc(error)}</p>`);
      if (phase === 'done') {
        results.forEach((r, i) => {
          if (r.silent) { parts.push(`<section class="dl-side"><h3>${esc(r.name)}</h3><p class="dl-error">${esc(I18n.T('No answer. Keep Phosphor open on that device, make sure it is up to date, and check again.'))}</p></section>`); return; }
          if (!r.missingHere.length && !r.missingThere.length) { parts.push(`<section class="dl-side"><h3>${esc(r.name)}</h3><p>${esc(I18n.T('Both devices have the same downloads.'))}</p></section>`); return; }
          if (r.missingHere.length) parts.push(`<section class="dl-side"><h3>${esc(I18n.Tf('Missing here: {0}', r.missingHere.length))}</h3>${songs(r.missingHere)}<div class="dl-row">${btn('get', 'Download here', undefined, i)}</div></section>`);
          if (r.missingThere.length) parts.push(`<section class="dl-side"><h3>${esc(I18n.Tf('Missing on {0}: {1}', r.name, r.missingThere.length))}</h3>${songs(r.missingThere)}<div class="dl-row">${r.sent ? `<p>${esc(I18n.Tf('Sent. Confirm it on {0}.', r.name))}</p>` : btn('ask', 'Ask it to download', 'btn-outline-pill', i)}</div></section>`);
        });
      }
      if (!st.connected.length) parts.push(`<p>${esc(I18n.T('Your other device isn’t connected. Open Phosphor on it; this window notices by itself.'))}</p>`);
      else {
        if (phase === 'idle' && !error) parts.push(`<p>${esc(I18n.Tf('Connected: {0}. Nothing is compared or downloaded until you say so.', st.connected.map(nameOf).join(', ')))}</p>`);
        parts.push(`<div class="dl-row">${btn('check', phase === 'done' ? 'Check again' : 'Check now', phase === 'done' ? 'btn-outline-pill' : 'btn-pill-primary')}</div>`);
      }
    }
    box.innerHTML = parts.join('');
  }
  function open() {
    if (!offer && phase === 'done') { phase = 'idle'; results = []; } // an old answer would look like a fresh one
    render();
    window.PhosphorCore.openModal($('dl-match-modal'));
  }
  function close() { offer = null; window.PhosphorCore.closeModal($('dl-match-modal')); }
  function onClick(e) {
    const b = e.target.closest('[data-dl]');
    if (!b) return;
    const C = window.PhosphorCore;
    const r = results[Number(b.dataset.i)];
    const act = b.dataset.dl;
    if (act === 'check') check();
    else if (act === 'link') { close(); C.openSettings('sync'); }
    else if (act === 'get' && r) { close(); C.downloadAll({ name: I18n.Tf('From {0}', r.name), tracks: playable(r.missingHere) }); }
    else if (act === 'ask' && r) { r.sent = window.PhosphorSync.send(r.id, { t: 'dl-want', tracks: r.missingThere }); if (!r.sent) C.toast(I18n.Tm('That device just disconnected'), 'error'); render(); }
    else if (act === 'take-offer' && offer) { const o = offer; close(); C.downloadAll({ name: I18n.Tf('From {0}', o.name), tracks: o.tracks }); }
    else if (act === 'drop-offer') close();
  }
  function lamp() {
    const st = status();
    document.body.classList.toggle('peer-on', st.connected.length > 0);
    const box = $('dl-match-modal');
    if (box && !box.classList.contains('hidden') && phase !== 'checking') render();
  }
  function mount() {
    const box = $('dl-match-modal');
    if (!box) return;
    $('dl-match-body').addEventListener('click', onClick);
    $('btn-dl-match-close').addEventListener('click', close);
    box.addEventListener('click', (e) => { if (e.target === box) close(); });
    document.addEventListener('click', (e) => { if (e.target.closest('[data-open-dl-match]')) open(); });
    window.addEventListener('phosphor:peer', onPeer);
    window.addEventListener('phosphor:sync-status', lamp);
    lamp();
  }
  if (window.PhosphorCore) mount(); else window.addEventListener('phosphor:ready', mount, { once: true });
  window.PhosphorDownloads = { note, open, check, mine };
})();
