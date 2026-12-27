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
    return out.title && (out.url || out.id) ? out : null;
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
  function compareDownloads(mine, theirs) {
    const a = unique(mine);
    const b = unique(theirs);
    const minus = (x, y) => { const both = unique([...y, ...x]); return both.slice(y.length); };
    return { missingHere: minus(b, a), missingThere: minus(a, b) };
  }
  const api = { compact, unique, compareDownloads };
  if (node) module.exports = api; else root.PhosphorDownloadMatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
