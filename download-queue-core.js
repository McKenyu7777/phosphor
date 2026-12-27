// The download list: songs wait their turn, a few download at a time, each can be stopped or tried again, and the
// whole list can be paused. No DOM, no network: downloads.js runs it, test/download-queue.test.js tests it.
(function (root) {
  const node = typeof module === 'object' && module.exports;
  const batch = node ? require('./download-batch') : root.PhosphorDownloadBatch;
  const OPEN = new Set(['waiting', 'active']);

  // worker(item, { signal, fresh, progress }) resolves with details about the saved file, or throws (err.status for an HTTP answer)
  function createQueue({ worker, concurrency = 2, retries = 3, onChange = () => {}, now = () => Date.now(), later = (f, ms) => setTimeout(f, ms), forget = (t) => clearTimeout(t), backoff = {}, items = [], paused = false }) {
    const list = items;
    const running = new Map(); // id -> AbortController
    let seq = list.reduce((n, i) => Math.max(n, i.id), 0);
    let busyUntil = 0; // YouTube refused: everybody waits
    let timer = null;
    const find = (id) => list.find((i) => i.id === id);
    const changed = (item) => onChange(item || null);

    function add(songs, common = {}) {
      const added = songs.map((track) => ({ id: ++seq, track, status: 'waiting', phase: '', pct: 0, tries: 0, error: '', at: 0, ...common }));
      list.push(...added);
      changed();
      pump();
      return added;
    }
    function pump() {
      if (timer) { forget(timer); timer = null; }
      if (api.paused) return;
      const t = now();
      let soonest = Infinity;
      for (const item of list) {
        if (running.size >= concurrency) return;
        if (item.status !== 'waiting' || running.has(item.id)) continue;
        const from = Math.max(item.at || 0, busyUntil);
        if (from > t) { soonest = Math.min(soonest, from); continue; }
        start(item);
      }
      if (soonest < Infinity) timer = later(pump, Math.max(50, soonest - now()));
    }
    async function start(item) {
      const ctl = new AbortController();
      running.set(item.id, ctl);
      Object.assign(item, { status: 'active', phase: 'starting', pct: 0, error: '' });
      changed(item);
      try {
        const done = await worker(item, {
          signal: ctl.signal, fresh: item.tries > 0 || !!item.fresh,
          progress: (phase, pct) => { if (!ctl.signal.aborted && item.status === 'active' && (item.phase !== phase || item.pct !== pct)) { item.phase = phase; item.pct = pct; changed(item); } },
        });
        if (!ctl.signal.aborted) Object.assign(item, { status: 'done', phase: '', pct: 100, info: done || {}, endedAt: now() });
      } catch (err) {
        // stopped by the listener: cancel(), pause() or remove() already said what the song is now
        if (!ctl.signal.aborted) {
          const kind = batch.classifyError(err);
          item.error = String((err && err.message) || 'Download failed').slice(0, 300);
          if (kind === 'fatal' || item.tries >= retries) Object.assign(item, { status: 'failed', phase: '' });
          else {
            item.tries++;
            const ms = batch.backoffMs(item.tries, kind, backoff);
            if (kind === 'rate') busyUntil = Math.max(busyUntil, now() + ms);
            Object.assign(item, { status: 'waiting', phase: kind === 'rate' ? 'busy' : 'again', pct: 0, at: now() + ms });
          }
        }
      }
      if (running.get(item.id) === ctl) running.delete(item.id);
      changed(item);
      pump();
    }
    function stop(item, next) {
      const ctl = running.get(item.id);
      Object.assign(item, { phase: '', pct: 0, ...next });
      if (ctl) { running.delete(item.id); ctl.abort(); }
    }
    const api = {
      list, paused, add, pump,
      get busyUntil() { return busyUntil; },
      open: () => list.filter((i) => OPEN.has(i.status)).length,
      pause() { api.paused = true; for (const i of list) if (i.status === 'active') stop(i, { status: 'waiting' }); if (timer) { forget(timer); timer = null; } changed(); },
      resume() { api.paused = false; busyUntil = 0; for (const i of list) if (i.status === 'waiting') i.at = 0; changed(); pump(); },
      cancel(id) { const i = find(id); if (i && OPEN.has(i.status)) { stop(i, { status: 'stopped' }); changed(i); pump(); } },
      cancelAll() { for (const i of list) if (OPEN.has(i.status)) stop(i, { status: 'stopped' }); changed(); },
      retry(id, extra) { const i = find(id); if (i && !OPEN.has(i.status)) { Object.assign(i, { status: 'waiting', phase: '', pct: 0, tries: 0, at: 0, error: '', fresh: true }, extra); changed(i); pump(); } },
      retryFailed() { for (const i of list) if (i.status === 'failed' || i.status === 'stopped') Object.assign(i, { status: 'waiting', phase: '', pct: 0, tries: 0, at: 0, error: '', fresh: true }); changed(); pump(); },
      remove(id) { const at = list.findIndex((i) => i.id === id); if (at < 0) return; const i = list[at]; list.splice(at, 1); stop(i, { status: 'stopped' }); changed(); pump(); },
      clearFinished() { for (let n = list.length - 1; n >= 0; n--) if (!OPEN.has(list[n].status) && list[n].status !== 'failed') list.splice(n, 1); changed(); },
    };
    return api;
  }

  // what is kept for the next start: a half-done song starts over
  const pack = (list, cap = 2000) => list.slice(-cap).map(({ id, track, status, error, info, from, format, quality, endedAt, force }) => ({ id, track, status: status === 'active' ? 'waiting' : status, error, info, from, format, quality, endedAt, force }));
  function unpack(v) {
    return (Array.isArray(v) ? v : []).filter((i) => i && Number.isInteger(i.id) && i.track && typeof i.track.title === 'string' && ['waiting', 'done', 'failed', 'stopped', 'skipped'].includes(i.status))
      .map((i) => ({ phase: '', pct: 0, tries: 0, at: 0, error: '', ...i }));
  }
  const api = { createQueue, pack, unpack };
  if (node) module.exports = api; else root.PhosphorQueue = api;
})(typeof window !== 'undefined' ? window : globalThis);
