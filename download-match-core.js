// Which downloads two devices don't share. The same song counts once even when the devices took it from
// different uploads. No network, no DOM: download-match.js runs it, test/download-match.test.js in Node.
(function (root) {
  const node = typeof module === 'object' && module.exports;
  const lib = node ? require('./library-pages') : root.PhosphorLibrary;
  const rec = node ? require('./recommend-core') : root.PhosphorRecommend;
  const PLATFORMS = ['youtube', 'ytmusic', 'soundcloud', 'tiktok'];
  const text = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const https = (v) => { try { return typeof v === 'string' && v.length < 2048 && new URL(v).protocol === 'https:' ? v : ''; } catch (e) { return ''; } };

  // what is sent about a song, and all that is accepted about one from another device
  function compact(t) {
    if (!t || typeof t !== 'object' || t.platform === 'local') return null;
    const out = { id: text(String(t.id == null ? '' : t.id), 200), title: text(t.title, 300), artist: text(t.artist, 300), platform: PLATFORMS.includes(t.platform) ? t.platform : 'youtube', url: https(t.url), thumbnail: https(t.thumbnail) };
    if (Number(t.duration) > 0) out.duration = Math.round(Number(t.duration));
    if (Number(t.added) > 0) out.added = Math.round(Number(t.added)); // when the file came onto that device
    // a file that doesn't say which video it is: it counts as there, but nobody can fetch it by link
    if (!out.url && !out.id) { if (t.have) out.have = true; else return null; }
    return out.title ? out : null;
  }
  const keyOf = (t) => {
    const n = rec.cleanVideoTitle(t.title, t.artist);
    return `${lib.nameKey(n.artist)}::${lib.nameKey(n.title)}`;
  };
  function unique(tracks) {
    const seen = new Set();
    const out = [];
    for (const t0 of (Array.isArray(tracks) ? tracks : []).slice(0, 20000)) {
      const t = compact(t0);
      if (!t) continue;
      const k = keyOf(t);
      const id = t.id && `${t.platform === 'ytmusic' ? 'youtube' : t.platform}:${t.id}`;
      if (seen.has(k) || (id && seen.has(id))) continue;
      seen.add(k);
      if (id) seen.add(id);
      out.push(t);
    }
    return out;
  }
  // the songs of a device: its files, and the songs known there whose file exists (they may name a file's video)
  function inventory(files, known) {
    const by = new Map((known || []).map((t) => [keyOf(t), t]));
    const named = (files || []).filter(Boolean).map((f) => { const k = !f.id && !f.url && f.title ? by.get(keyOf({ title: String(f.title), artist: String(f.artist || '') })) : null; return k ? { ...f, id: k.id, url: k.url, platform: k.platform, thumbnail: k.thumbnail } : f; });
    return unique([...named, ...(known || [])]);
  }
  // songs a device can download, with an address for each
  const gettable = (l) => l.map((t) => (t.have ? null : t.url ? t : /^[\w-]{11}$/.test(t.id) ? { ...t, url: `https://www.youtube.com/watch?v=${t.id}` } : null)).filter(Boolean);
  function compareDownloads(mine, theirs) {
    const a = unique(mine);
    const b = unique(theirs);
    const newest = (p, q) => (q.added || 0) - (p.added || 0);
    const minus = (x, y) => gettable(unique([...y, ...x]).slice(y.length)).sort(newest);
    return { missingHere: minus(b, a), missingThere: minus(a, b) };
  }
  const api = { compact, unique, inventory, gettable, compareDownloads };
  if (node) module.exports = api; else root.PhosphorDownloadMatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
