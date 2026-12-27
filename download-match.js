// Match downloads between linked devices, by hand: opening this window compares what each device has, and one button
// gets the new songs on both. Each device downloads its own copy; no files are sent. sync.js carries the messages
// (only between devices that proved the group secret).
(() => {
  const Core = window.PhosphorDownloadMatch;
  const I18n = window.PhosphorI18n || (() => { const f = (s, ...a) => String(s).replace(/\{(\d)\}/g, (_, i) => (a[i] != null ? a[i] : '')); return { T: (s) => s, Tf: f, Tm: f }; })();
  const T = (s) => I18n.T(s), Tf = (s, ...a) => I18n.Tf(s, ...a);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LEDGER = 'phosphor_downloads';
  const DAYS = 'phosphor_dl_match_days';
  const WAIT = 25000;
  const SHOWN = 200;
  const stored = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };

  // songs whose download was started here; whether the file is (still) there is checked when it matters
  function note(track) {
    const t = Core.compact(track);
    if (!t) return;
    const l = Core.unique([t, ...stored(LEDGER)]).slice(0, 5000);
    try { localStorage.setItem(LEDGER, JSON.stringify(l)); } catch (e) {}
  }
  // every song on this device: the files themselves (whichever app saved them), and songs known here whose file exists
  async function mine() {
    const C = window.PhosphorCore;
    const files = await window.PhosphorRecent.deviceSongs();
    const known = Core.unique([...stored(LEDGER), ...C.state.favorites, ...C.state.playlists.flatMap((p) => (p && p.tracks) || []), ...C.state.history]);
    const there = known.length ? await C.downloadedInFolder(known) : [];
    return Core.inventory(files, known.filter((_, i) => there[i]));
  }

  let phase = 'idle'; // idle | checking | done
  let error = '';
  let asked = 0;
  let days = (() => { const v = localStorage.getItem(DAYS); return v !== null && window.PhosphorRecent.PERIODS.includes(Number(v)) ? Number(v) : 7; })();
  const off = new Set(); // songs the listener unticked
  const waiting = new Map(); // question number -> resolve
  let results = []; // [{ id, name, missingHere, missingThere, silent, sent }]

  const status = () => window.PhosphorSync.status();
  const nameOf = (id) => { const m = status().members[id]; return (m && m.name) || T('Other device'); };

  async function check() {
    if (phase === 'checking') return;
    const st = status();
    error = '';
    results = [];
    off.clear();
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
    } catch (e) {
      console.warn('[match downloads]', e && e.message);
      error = T("Couldn't read this device's downloads. Try again.");
    }
    phase = 'done';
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
      const tracks = Core.gettable(Core.unique(msg.tracks));
      if (!tracks.length) return;
      // go: the button for both devices was pressed there, after the list was shown
      if (msg.go === true) { get(tracks, nameOf(id)); return; }
      offer = { name: nameOf(id), tracks };
      open();
    }
  }
  let offer = null; // songs an older Phosphor on the other device asks this one to get

  async function get(tracks, from) {
    const C = window.PhosphorCore;
    const { added } = await window.PhosphorDownloadList.add(tracks, { from: Tf('From {0}', from), format: localStorage.getItem('phosphor_download_format') || 'mp3' });
    if (added) C.toast(added === 1 ? I18n.Tm('Downloading 1 song from {0}', from) : I18n.Tm('Downloading {0} songs from {1}', added, from), 'info');
    return added;
  }

  // ---------- the window ----------
  const keyOf = (t) => t.id || t.url;
  const inPeriod = (t) => !days || (t.added || 0) >= Date.now() - days * 864e5;
  const chosen = (l) => l.filter((t) => inPeriod(t) && !off.has(keyOf(t)));
  function songs(l, ticks) {
    const rows = l.slice(0, SHOWN).map((t) => (ticks
      ? `<li><label><input type="checkbox" data-song="${esc(keyOf(t))}"${off.has(keyOf(t)) ? '' : ' checked'}><b>${esc(t.title)}</b><i>${esc(t.artist)}</i></label></li>`
      : `<li><b>${esc(t.title)}</b><i>${esc(t.artist)}</i></li>`)).join('');
    return `<ul class="dl-songs">${rows}${l.length > SHOWN ? `<li class="more">${esc(Tf('and {0} more', l.length - SHOWN))}</li>` : ''}</ul>`;
  }
  const btn = (act, label, cls = 'btn-pill-primary') => `<button type="button" class="${cls}" data-dl="${act}">${esc(label)}</button>`;
  const side = (name, body) => `<section class="dl-side"><h3>${esc(name)}</h3>${body}</section>`;
  const counts = () => ({ here: Core.unique(results.flatMap((r) => chosen(r.missingHere || []))).length, there: results.reduce((n, r) => n + chosen(r.missingThere || []).length, 0) });
  const buttonLabel = ({ here, there }) => (here + there === 1 ? T('Download 1 song') : Tf('Download {0} songs', here + there));

  function resultHtml() {
    const parts = [`<div class="day-chips" role="group" aria-label="${esc(T('Songs added in'))}">${window.PhosphorRecent.chips(days)}</div>`];
    let older = 0;
    let any = false;
    for (const r of results) {
      if (r.silent) { parts.push(side(r.name, `<p class="dl-error">${esc(T('No answer. Keep Phosphor open on that device, make sure it is up to date, and check again.'))}</p>`)); continue; }
      const here = r.missingHere.filter(inPeriod), there = r.missingThere.filter(inPeriod);
      older += r.missingHere.length + r.missingThere.length - here.length - there.length;
      if (here.length) parts.push(side(Tf('New on {0}, missing here: {1}', r.name, here.length), songs(here, true)));
      if (there.length) parts.push(side(Tf('New here, missing on {0}: {1}', r.name, there.length), songs(there, true)));
      any = any || here.length + there.length > 0;
    }
    if (!any && results.some((r) => !r.silent)) parts.push(`<p>${esc(older ? T('Nothing new in this period.') : T('Both devices have the same downloads.'))}</p>`);
    if (older) parts.push(`<p>${esc(older === 1 ? T('1 older song is on one device only. Pick a longer period to see it.') : Tf('{0} older songs are on one device only. Pick a longer period to see them.', older))}</p>`);
    const c = counts();
    parts.push(`<div class="dl-row dl-foot">${any ? `<button type="button" class="btn-pill-primary" data-dl="get"${c.here + c.there ? '' : ' disabled'}>${esc(buttonLabel(c))}</button>` : ''}${btn('check', T('Check again'), 'btn-outline-pill')}</div>`);
    return parts.join('');
  }
  function render() {
    const box = $('dl-match-body');
    if (!box) return;
    const st = status();
    let html;
    if (offer) {
      html = side(Tf('{0} has {1} songs this device doesn’t', offer.name, offer.tracks.length), `${songs(offer.tracks)}<div class="dl-row">${btn('take-offer', T('Download here'))}${btn('drop-offer', T('Not now'), 'btn-outline-pill')}</div>`);
    } else if (!st.group) {
      html = `<p>${esc(T('Link your phone and computer first. Then you can compare what each one has downloaded.'))}</p><div class="dl-row">${btn('link', T('Link a device'))}</div>`;
    } else if (phase === 'checking') html = `<p class="dl-busy">${esc(T('Comparing downloads…'))}</p>`;
    else if (error) html = `<p class="dl-error">${esc(error)}</p><div class="dl-row">${btn('check', T('Check again'))}</div>`;
    else if (phase === 'done' && results.length) html = resultHtml();
    else html = `<p>${esc(T('Your other device isn’t connected. Open Phosphor on it; this window notices by itself.'))}</p>`;
    const tops = [...box.querySelectorAll('.dl-songs')].map((l) => l.scrollTop);
    box.innerHTML = html;
    box.querySelectorAll('.dl-songs').forEach((l, i) => { l.scrollTop = tops[i] || 0; });
  }
  const isOpen = () => { const box = $('dl-match-modal'); return !!box && !box.classList.contains('hidden'); };
  // pressing Sync is the question: the answer from last time would look like a fresh one
  function open() {
    if (!offer && phase === 'done') { phase = 'idle'; results = []; error = ''; }
    render();
    window.PhosphorCore.openModal($('dl-match-modal'));
    if (!offer && phase === 'idle') check();
  }
  function close() { offer = null; window.PhosphorCore.closeModal($('dl-match-modal')); }
  function getBoth() {
    const C = window.PhosphorCore;
    const here = Core.gettable(Core.unique(results.flatMap((r) => chosen(r.missingHere || []))));
    const from = results.filter((r) => (r.missingHere || []).length).map((r) => r.name).join(', ');
    let sent = 0;
    for (const r of results) {
      const want = chosen(r.missingThere || []);
      if (!want.length) continue;
      if (window.PhosphorSync.send(r.id, { t: 'dl-want', tracks: want, go: true })) sent += want.length;
      else C.toast(I18n.Tm('{0} just disconnected', r.name), 'error');
    }
    close();
    if (here.length) { get(here, from); window.PhosphorDownloadList.show(); }
    if (sent) setTimeout(() => C.toast(sent === 1 ? I18n.Tm('Your other device is getting 1 song') : I18n.Tm('Your other device is getting {0} songs', sent), 'success'), here.length ? 2500 : 0);
  }
  function onClick(e) {
    const chip = e.target.closest('[data-days]');
    if (chip) { days = Number(chip.dataset.days); try { localStorage.setItem(DAYS, days); } catch (x) {} render(); return; }
    const b = e.target.closest('[data-dl]');
    if (!b) return;
    const act = b.dataset.dl;
    if (act === 'check') check();
    else if (act === 'link') { close(); window.PhosphorCore.openSettings('sync'); }
    else if (act === 'get') getBoth();
    else if (act === 'take-offer' && offer) { const o = offer; close(); get(o.tracks, o.name); window.PhosphorDownloadList.show(); }
    else if (act === 'drop-offer') close();
  }
  function onTick(e) {
    const k = e.target.dataset && e.target.dataset.song;
    if (!k) return;
    if (e.target.checked) off.delete(k); else off.add(k);
    const c = counts();
    const b = $('dl-match-body').querySelector('[data-dl="get"]');
    if (b) { b.textContent = buttonLabel(c); b.disabled = !(c.here + c.there); }
  }
  let peers = 0;
  function lamp() {
    const st = status();
    document.body.classList.toggle('peer-on', st.connected.length > 0);
    const came = st.connected.length > peers;
    peers = st.connected.length;
    if (!isOpen() || phase === 'checking') return;
    if (came && !offer && phase === 'idle') check();
    else if (phase !== 'done') render();
  }
  function mount() {
    const box = $('dl-match-modal');
    if (!box) return;
    $('dl-match-body').addEventListener('click', onClick);
    $('dl-match-body').addEventListener('change', onTick);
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
