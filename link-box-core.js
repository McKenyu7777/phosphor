// Reads a pasted music link: which service, one song or a list, and a clean address to look it up with.
// No network, no DOM: link-box.js uses it in the app, server.js for Spotify, test/link-box.test.js in Node.
(function (root) {
  const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
  const VIDEO_ID = /^[\w-]{11}$/;
  const LIST_ID = /^[\w-]{10,64}$/;

  // -> { service: 'spotify'|'youtube', kind: 'track'|'album'|'playlist', id, url, list? } or null.
  // A song opened from inside a playlist is that song; `list` keeps the playlist it came from.
  function parseMusicLink(text) {
    const s = String(text || '').trim();
    const uri = s.match(/^spotify:(track|album|playlist):([A-Za-z0-9]{22})$/);
    if (uri) return spotify(uri[1], uri[2]);
    if (!s || /\s/.test(s)) return null;
    let u;
    try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch (e) { return null; }
    const host = u.hostname.toLowerCase();
    const path = u.pathname.split('/').filter(Boolean);
    if (host === 'open.spotify.com') {
      while (path.length && (/^intl-/.test(path[0]) || path[0] === 'embed')) path.shift();
      return ['track', 'album', 'playlist'].includes(path[0]) && SPOTIFY_ID.test(path[1] || '') ? spotify(path[0], path[1]) : null;
    }
    const yt = host === 'youtu.be' || /^(?:www\.|m\.|music\.)?youtube\.com$/.test(host);
    if (!yt) return null;
    const list = LIST_ID.test(u.searchParams.get('list') || '') ? u.searchParams.get('list') : '';
    const v = host === 'youtu.be' ? path[0] : path[0] === 'watch' ? u.searchParams.get('v') : ['shorts', 'embed', 'live'].includes(path[0]) ? path[1] : '';
    if (VIDEO_ID.test(v || '')) {
      // RD… is an endless mix and WL / LL need a login: only real playlists are worth offering
      const real = list && !/^(?:RD|WL$|LL$)/.test(list);
      return { service: 'youtube', kind: 'track', id: v, url: `https://www.youtube.com/watch?v=${v}`, ...(real ? { list } : {}) };
    }
    return path[0] === 'playlist' && list ? youtubeList(list) : null;
  }
  // every link in a pasted text, once each; words around them are ignored. bad: addresses that aren't music links
  function parseMusicLinks(text) {
    const links = [];
    const bad = [];
    const seen = new Set();
    // two links pasted without a space between them are still two
    for (const raw of String(text || '').replace(/(https?:\/\/)/gi, ' $1').split(/[\s,;<>"'()[\]]+/)) {
      const word = raw.replace(/[.!]+$/, '');
      if (!word) continue;
      const link = parseMusicLink(word);
      if (link) { if (!seen.has(link.url)) { seen.add(link.url); links.push(link); } } else if (/^https?:\/\/\S/i.test(word) && !bad.includes(word)) bad.push(word);
    }
    return { links: links.slice(0, 200), bad };
  }
  const spotify = (kind, id) => ({ service: 'spotify', kind, id, url: `https://open.spotify.com/${kind}/${id}` });
  const youtubeList = (id) => ({ service: 'youtube', kind: /^OLAK5uy/.test(id) ? 'album' : 'playlist', id, url: `https://www.youtube.com/playlist?list=${id}` });

  // the song on a Spotify track's embed page, or null
  function parseSpotifyTrack(entity) {
    const title = String((entity && (entity.name || entity.title)) || '').trim();
    if (!title) return null;
    const artist = Array.isArray(entity.artists) ? entity.artists.map((a) => a && (a.name || (a.profile && a.profile.name))).filter(Boolean).join(', ') : String(entity.subtitle || '');
    const ms = Number(entity.duration && entity.duration.totalMilliseconds) || Number(entity.duration_ms) || Number(entity.duration) || 0;
    return { title, artist: artist.trim(), duration: Math.round(ms / 1000) };
  }

  const api = { parseMusicLink, parseMusicLinks, youtubeList, parseSpotifyTrack };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PhosphorLink = api;
})(typeof window !== 'undefined' ? window : globalThis);
