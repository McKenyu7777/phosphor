// Reads an .m3u / .m3u8 playlist file, as music players export them, into songs. A file saved by yt-dlp carries its
// YouTube id ("Song [dQw4w9WgXcQ].mp3"), so it is that exact video on every device; the rest go by name.
// No network, no DOM: link-box.js uses it in the app, server.js for the ids, test/playlist-file.test.js in Node.
(function (root) {
  const squash = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');
  // "[Soundtrack]" is a word, not an id
  const isWord = (s) => /^(?:[A-Z]?[a-z]+|[A-Z]+|\d+)$/.test(s);
  function youtubeIdIn(name) {
    const m = /\[([\w-]{11})\]\s*(?:\.[a-z0-9]{2,5})?$/i.exec(String(name || ''));
    return m && !isWord(m[1]) ? m[1] : '';
  }
  const baseName = (p) => String(p || '').split(/[\\/]/).pop();
  const stem = (p) => baseName(p).replace(/\.[a-z0-9]{2,5}$/i, '');
  const NOISE = /\s*[([]\s*(?:official\s+)?(?:(?:music|lyrics?)\s+)?(?:video|audio|mv|visuali[sz]er|lyrics?)\s*[)\]]/gi;

  // The artist tag of a YouTube download is the channel: "Tove Lo" + "Tove Lo - Habits" is one artist named twice
  function nameSong(artist, title) {
    artist = /^<?unknown( artist)?>?$/i.test(artist) ? '' : artist.trim();
    title = title.replace(NOISE, '').trim() || title.trim();
    const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(title);
    if (m) {
      const [who, left, right] = [squash(artist), squash(m[1]), squash(m[2])];
      if (!who) return { artist: m[1], title: m[2] };
      if (left && (who.includes(left) || left.includes(who))) return { artist: /[,&]/.test(artist) || left.length > who.length && !/[,&]/.test(m[1]) ? artist : m[1], title: m[2] };
      // "Song - Artist"
      if (artist.split(/,\s*/).some((a) => squash(a).length > 2 && right.startsWith(squash(a)))) return { artist, title: m[1] };
    }
    return { artist, title };
  }

  // -> { name, songs: [{ title, artist, duration, file, id, url }], skipped }
  function parseM3u(text, fileName) {
    let name = '', info = null, skipped = 0;
    const songs = [];
    for (const raw of String(text || '').replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line[0] === '#') {
        const inf = /^#EXTINF:\s*(-?[\d.]+)(?:\s+[^,]*?)?,(.*)$/i.exec(line);
        const pl = /^#PLAYLIST:\s*(.+)$/i.exec(line);
        if (inf) info = { duration: Math.max(0, Math.round(Number(inf[1]) || 0)), text: inf[2].trim() };
        else if (pl) name = pl[1].trim();
        continue;
      }
      const meta = info || { duration: 0, text: '' };
      info = null;
      const web = /^https?:\/\//i.test(line);
      const yt = web && /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/))([\w-]{11})(?![\w-])/i.exec(line);
      if (web && !yt) { skipped++; continue; } // a radio station or another site's file
      let file = '';
      if (!web) { file = baseName(line); if (/^file:/i.test(line)) try { file = decodeURIComponent(file); } catch (e) {} }
      const id = yt ? yt[1] : youtubeIdIn(file);
      const shown = meta.text || stem(file).replace(/\s*\[[\w-]{11}\]$/, (x) => (id ? '' : x));
      const cut = shown.indexOf(' - ');
      const song = nameSong(cut > 0 ? shown.slice(0, cut) : '', cut > 0 ? shown.slice(cut + 3) : shown);
      if (!song.title && !id) { skipped++; continue; }
      songs.push({ title: song.title || 'YouTube', artist: song.artist, duration: meta.duration, file, id, url: id ? `https://www.youtube.com/watch?v=${id}` : '' });
      if (songs.length >= 5000) break;
    }
    return { name: name || stem(fileName).replace(/_+/g, ' ').trim(), songs, skipped };
  }

  // finds a playlist's song among the files of this device: the same file name, or else the same title and artist
  function fileFinder(library) {
    const by = new Map();
    for (const t of library || []) {
      const names = [t.name && `f:${squash(stem(t.name))}`, `t:${squash(t.artist)}|${squash(t.title)}`];
      for (const k of names) if (k && !by.has(k)) by.set(k, t);
    }
    return (s) => (s.file && by.get(`f:${squash(stem(s.file))}`)) || by.get(`t:${squash(s.artist)}|${squash(s.title)}`) || null;
  }

  const api = { parseM3u, youtubeIdIn, fileFinder };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PhosphorPlaylistFile = api;
})(typeof window !== 'undefined' ? window : globalThis);
