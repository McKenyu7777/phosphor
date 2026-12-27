// The Downloads page: every download goes through one list (download-queue-core.js) that keeps running while you do
// something else, shows how far each song is, and is still there after a restart (paused, so nothing uses data unasked).
(() => {
  const Core = window.PhosphorQueue;
  const I18n = window.PhosphorI18n || (() => { const f = (s, ...a) => String(s).replace(/\{(\d)\}/g, (_, i) => (a[i] != null ? a[i] : '')); return { T: (s) => s, Tf: f, Tm: f }; })();
  const T = (s) => I18n.T(s), Tf = (s, ...a) => I18n.Tf(s, ...a);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'phosphor_dl_queue';
  const SHOWN = 150; // rows drawn per group: a list of thousands stays quick
  const extras = new Map(); // song id -> { resolve, group } (functions can't be saved)
  let queue = null;
  let polling = null;
  const C = () => window.PhosphorCore;

  function save() {
    clearTimeout(save.t);
    save.t = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(Core.pack(queue.list))); } catch (e) {} }, 800);
  }
  // yt-dlp's long messages, down to what a listener can use
  function plainError(msg) {
    const s = String(msg || '');
    if (/sign in to confirm|not a bot|\b429\b|too many requests/i.test(s)) return T('YouTube is limiting downloads right now. Wait a while, then retry.');
    if (/\b403\b|forbidden/i.test(s)) return T('YouTube refused this download. Retry in a few minutes.');
    if (/private video|members-only|video unavailable|not available|removed/i.test(s)) return T('This upload is not available. Try another version from search.');
    if (/confirm your age|age-restricted/i.test(s)) return T('Age-restricted on YouTube, so it can’t be downloaded.');
    if (/failed to fetch|network|timed out|getaddrinfo|ENOTFOUND|unable to download/i.test(s)) return T('The connection dropped. Check your internet, then retry.');
    if (/ffmpeg|ffprobe|yt-dlp.*not|not installed|ENOENT/i.test(s)) return T('yt-dlp or ffmpeg is missing. Install them in Settings, then retry.');
    if (/ENOSPC|no space/i.test(s)) return T('The disk is full. Free some space, then retry.');
    const line = (s.match(/ERROR:[^\n]*/g) || [s]).pop().replace(/^ERROR:\s*(?:\[[^\]]*\]\s*)?/, '');
    return line.slice(0, 160) || T('Download failed');
  }

  async function worker(item, { signal, fresh, progress }) {
    const extra = extras.get(item.id) || {};
    let src = item.track;
    if (extra.resolve) {
      progress('finding', 0);
      const hit = await extra.resolve(item.track).catch(() => null);
      if (hit && hit.url) src = { ...item.track, url: hit.url, id: hit.id || item.track.id };
    }
    if (signal.aborted) return null;
    const job = `d${item.id}-${Date.now().toString(36)}`;
    item.job = job;
    const t = item.track;
    const q = new URLSearchParams({
      url: src.url || '', id: String(src.id || ''), title: t.title || '', artist: t.artist || '', album: t.album || '', duration: String(Number(t.duration) || 0),
      thumbnail: /^https:/.test(t.thumbnail || '') ? t.thumbnail : '', platform: t.platform || 'youtube', format: item.format || 'mp3', quality: item.quality || '0', job,
    });
    if (fresh) q.set('fresh', '1');
    poll();
    const res = await fetch(`${C().base()}/api/download?${q}`, { signal });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch (e) { throw Object.assign(new Error(text || 'server error'), { status: res.status }); }
    if (!data.success) throw Object.assign(new Error(data.error || 'Download failed'), { status: res.status === 500 ? 0 : res.status });
    if (window.PhosphorDownloads) window.PhosphorDownloads.note({ ...t, url: src.url, id: src.id });
    return { file: data.filename, dir: data.directory, ...(data.info || {}) };
  }
  function poll() {
    if (polling) return;
    polling = setInterval(async () => {
      const active = queue.list.filter((i) => i.status === 'active' && i.job);
      if (!queue.list.some((i) => i.status === 'active')) { clearInterval(polling); polling = null; return; }
      if (!active.length || document.hidden) return;
      try {
        const d = await (await fetch(`${C().base()}/api/download-progress?jobs=${active.map((i) => i.job).join(',')}`)).json();
        for (const i of active) { const p = d.jobs && d.jobs[i.job]; if (p && i.status === 'active' && (i.phase !== p.phase || i.pct !== p.pct)) { i.phase = p.phase; i.pct = p.pct; patch(i); } }
      } catch (e) {}
    }, 600);
  }

  // songs: tracks. from: the playlist's name. resolve(track): finds an album's song on YouTube. -> how many were added
  async function add(songs, { from = '', format = 'mp3', quality = '0', resolve = null, onProgress = null, onDone = null } = {}) {
    const waiting = new Set(queue.list.filter((i) => i.status === 'waiting' || i.status === 'active').map((i) => keyOf(i.track)));
    const fresh = songs.filter((t) => t && t.platform !== 'local' && !waiting.has(keyOf(t)) && waiting.add(keyOf(t))).map(slim);
    const there = await C().downloadedInFolder(fresh).catch(() => null);
    const group = { left: 0, total: 0, had: 0, onProgress, onDone, ok: 0 };
    const need = fresh.filter((_, i) => !(there && there[i]));
    const have = fresh.filter((_, i) => there && there[i]);
    group.total = group.left = need.length;
    group.had = have.length;
    const was = queue.paused;
    queue.paused = true; // nobody starts before its extras are known
    for (const i of queue.add(have, { from, format, quality })) i.status = 'skipped';
    for (const i of queue.add(need, { from, format, quality })) extras.set(i.id, { resolve, group });
    queue.paused = was;
    if (!need.length && onDone) onDone(have.length, fresh.length);
    else if (onProgress) onProgress(0, need.length);
    if (was && need.length) C().toast(I18n.Tm('Added. Downloads are paused: press Resume to start.'), 'info');
    change();
    queue.pump();
    return { added: need.length, skipped: have.length };
  }
  const keyOf = (t) => `${String(t.artist || '').toLowerCase().trim()}|${String(t.title || '').toLowerCase().trim()}`;
  const slim = (t) => { const o = {}; for (const k of ['id', 'title', 'artist', 'album', 'url', 'platform', 'duration', 'thumbnail']) if (t[k]) o[k] = t[k]; if (String(o.thumbnail || '').startsWith('data:')) delete o.thumbnail; return o; };

  const ended = new Set();
  function change(item) {
    if (item && !['waiting', 'active'].includes(item.status) && !ended.has(item)) {
      ended.add(item);
      const g = (extras.get(item.id) || {}).group;
      if (g) {
        g.left--;
        if (item.status === 'done') g.ok++;
        if (g.onProgress) g.onProgress(Math.min(g.total - g.left, g.total - 1), g.total);
        if (g.left <= 0) { if (g.onDone) g.onDone(g.ok + g.had, g.total + g.had); g.onProgress = g.onDone = null; }
      }
    } else if (item) ended.delete(item);
    if (item && item.status === 'active' && patch(item)) { save(); return; }
    draw();
    save();
    if (item && item.status === 'done') window.dispatchEvent(new Event('phosphor:library'));
    if (item && !queue.open() && !queue.paused) {
      const bad = queue.list.filter((i) => i.status === 'failed').length;
      C().toast(bad ? I18n.Tm('Downloads finished. {0} failed.', bad) : I18n.Tm('All downloads finished'), bad ? 'error' : 'success');
    }
  }

  // ---------- page ----------
  const PHASE = { starting: 'Starting', finding: 'Finding the song', downloading: 'Downloading', converting: 'Converting', tagging: 'Adding info, cover and lyrics' };
  function status(i) {
    if (i.status === 'active') return `${T(PHASE[i.phase] || 'Starting')}${i.phase === 'downloading' && i.pct ? ` ${i.pct}%` : ''}`;
    if (i.status === 'waiting') return i.phase === 'busy' ? T('YouTube is busy. Trying again soon.') : i.phase === 'again' ? T('Failed once. Trying again soon.') : T('Waiting');
    if (i.status === 'failed') return plainError(i.error);
    if (i.status === 'stopped') return T('Stopped');
    if (i.status === 'skipped') return T('Already in your download folder');
    const d = i.info || {};
    if (d.tagged === false) return T('Saved, but its info could not be added');
    return [d.album ? `${d.album}${d.year ? ` (${d.year})` : ''}` : T('Album not found'), d.cover ? T('cover') : T('no cover'), d.lyrics === 'timed' ? T('timed lyrics') : d.lyrics ? T('lyrics') : T('no lyrics found')].join(', ');
  }
  // the bar covers the whole job, so it doesn't run to the end and then sit there converting
  const width = (i) => (i.phase === 'downloading' ? 5 + i.pct * 0.8 : i.phase === 'converting' ? 90 : i.phase === 'tagging' ? 96 : 3);
  const button = (act, id, label, title) => `<button type="button" class="btn-outline-pill" data-dq="${act}" data-id="${id}" aria-label="${esc(`${T(label)}: ${title}`)}">${esc(T(label))}</button>`;
  function row(i) {
    const t = i.track;
    const acts = i.status === 'active' || i.status === 'waiting' ? button('cancel', i.id, 'Cancel', t.title)
      : i.status === 'skipped' ? button('again', i.id, 'Download again', t.title)
        : i.status === 'done' ? button('remove', i.id, 'Clear', t.title) : button('again', i.id, 'Retry', t.title) + button('remove', i.id, 'Clear', t.title);
    return `<li class="dq-row dq-${i.status}" data-row="${i.id}"><div class="dq-text"><b>${esc(t.title || 'Untitled')}</b><span>${esc(t.artist || '')}</span></div>
      <div class="dq-state"><span class="dq-status">${esc(status(i))}</span>${i.status === 'active' ? `<i class="dq-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${i.pct}" aria-label="${esc(t.title)}"><i style="width:${width(i)}%"></i></i>` : ''}</div><div class="dq-acts">${acts}</div></li>`;
  }
  function patch(i) {
    const el = document.querySelector(`#downloads-list [data-row="${i.id}"].dq-active`);
    if (!el) return false;
    el.querySelector('.dq-status').textContent = status(i);
    const bar = el.querySelector('.dq-bar');
    bar.setAttribute('aria-valuenow', i.pct);
    bar.firstChild.style.width = `${width(i)}%`;
    return true;
  }
  function draw() {
    if (draw.t) return;
    draw.t = setTimeout(() => { draw.t = 0; render(); }, 60);
  }
  function render() {
    const open = queue.open();
    for (const id of ['downloads-count', 'dash-downloads-count']) { const b = $(id); if (b) { b.textContent = open; b.hidden = !open; } }
    document.body.classList.toggle('downloads-on', open > 0 && !queue.paused);
    const view = $('view-downloads');
    if (!view || !view.classList.contains('active')) return;
    const by = (...s) => queue.list.filter((i) => s.includes(i.status));
    const active = by('active'), waiting = by('waiting'), failed = by('failed', 'stopped'), done = by('done', 'skipped').reverse();
    const total = queue.list.length;
    $('downloads-summary').textContent = !total ? '' : open
      ? `${Tf('{0} of {1} finished', total - open, total)}${queue.paused ? `, ${T('paused')}` : ''}`
      : Tf('{0} finished', done.length) + (failed.length ? `, ${Tf('{0} not downloaded', failed.length)}` : '');
    const pause = $('btn-downloads-pause');
    pause.hidden = !open;
    pause.textContent = T(queue.paused ? 'Resume' : 'Pause');
    pause.className = queue.paused ? 'btn-pill-primary' : 'btn-outline-pill';
    $('btn-downloads-retry').hidden = !failed.length;
    $('btn-downloads-cancel').hidden = !open;
    $('btn-downloads-clear').hidden = !done.length && !by('stopped').length;
    const group = (name, items) => (items.length ? `<h3>${esc(T(name))} <span>${items.length}</span></h3><ul>${items.slice(0, SHOWN).map(row).join('')}</ul>${items.length > SHOWN ? `<p class="dq-more">${esc(Tf('and {0} more', items.length - SHOWN))}</p>` : ''}` : '');
    $('downloads-list').innerHTML = total ? group('Downloading', active) + group('Not downloaded', failed) + group('Waiting', waiting) + group('Finished', done)
      : `<div class="dq-empty"><p>${esc(T('Nothing here yet. Paste links, or press Download on a song, album or playlist.'))}</p><button type="button" class="btn-pill-primary" data-dq="paste">${esc(T('Paste links'))}</button></div>`;
  }
  function show() { C().switchView('downloads'); }

  function mount() {
    let old = [];
    try { old = Core.unpack(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (e) {}
    const left = old.filter((i) => i.status === 'waiting').length;
    queue = Core.createQueue({ worker, items: old, paused: left > 0, onChange: change });
    old.forEach((i) => { if (i.status !== 'waiting') ended.add(i); });
    if (left) setTimeout(() => C().toast(I18n.Tm('{0} downloads left from last time. Open Downloads to resume.', left), 'info'), 4000);
    const view = $('view-downloads');
    view.addEventListener('click', (e) => {
      const b = e.target.closest('[data-dq]');
      if (!b) return;
      const id = Number(b.dataset.id);
      const act = b.dataset.dq;
      if (act === 'cancel') queue.cancel(id);
      else if (act === 'again') queue.retry(id);
      else if (act === 'remove') queue.remove(id);
      else if (act === 'paste') window.PhosphorLinkBox.open();
    });
    $('btn-downloads-pause').addEventListener('click', () => (queue.paused ? queue.resume() : queue.pause()));
    $('btn-downloads-retry').addEventListener('click', () => { queue.retryFailed(); if (queue.paused) queue.resume(); });
    $('btn-downloads-cancel').addEventListener('click', () => { if (queue.open() < 5 || confirm(Tf('Cancel {0} downloads?', queue.open()))) queue.cancelAll(); });
    $('btn-downloads-clear').addEventListener('click', () => queue.clearFinished());
    $('nav-downloads').addEventListener('click', show);
    new MutationObserver(() => { if (view.classList.contains('active')) render(); }).observe(view, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('phosphor:i18n', draw);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
    window.addEventListener('pagehide', () => { try { localStorage.setItem(KEY, JSON.stringify(Core.pack(queue.list))); } catch (e) {} });
    render();
  }
  if (window.PhosphorCore) mount(); else window.addEventListener('phosphor:ready', mount, { once: true });
  window.PhosphorDownloadList = { add, show, plainError, get queue() { return queue; } };
})();
