// Recommendations (#19), the parts that are plain data: reading YouTube Music's radio for a song (its "Up next"
// watch playlist) and Last.fm's similar songs and artists, and keeping blocked and just-played songs out.
// No network: server.js fetches and uses these in My Wave / the Daily Mixes, test/recommend-core.test.js runs them.
(function (root) {
  const lib = typeof module === 'object' && module.exports ? require('./library-pages') : root.PhosphorLibrary;
  const list = (v) => (Array.isArray(v) ? v : []);
  const VIDEO_ID = /^[\w-]{11}$/;
  const runsText = (r) => list(r && r.runs).map((x) => (x && x.text) || '').join('');

  function parseLength(text) {
    const s = String(text || '').trim();
    if (!/^\d+(:\d{1,2}){1,2}$/.test(s)) return 0;
    return s.split(':').map(Number).reduce((acc, n) => acc * 60 + n, 0);
  }

  // "(Official Music Video) [4K Remaster]" and the like: not part of the song's name
  const TITLE_NOISE = /\s*[([][^)\]]*\b(?:official|video|audio|lyrics?|visuali[sz]er|hd|hq|4k|remaster(?:ed)?|upgrade|mv|m\/v)\b[^)\]]*[)\]]/gi;
  // talk, not songs
  const NOT_MUSIC = /\b(?:documentary|interview|trailer|reaction|behind the scenes|making of|podcast|full album|live stream)\b/i;
  const fold = (x) => String(x || '').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f\u20d0-\u20ff\ufe00-\ufe0f]/g, '').replace(/[^\p{L}\p{N}\p{M}]/gu, '');

  // A video's title often carries its artist ("Radiohead - No Surprises (Official Video)"): the song's own name,
  // and the artist the title names (a re-upload's channel is not the artist).
  // "Song - Remastered 2011", "Song - Live at Wembley", "Song - Radio Edit": a version of the song, not "Artist - Song"
  // only tags that say what kind of version they are: a bare "Mono", "Stereo", "Demo" or "Live in the Moment"
  // after an artist's name is a song called that
  const VERSION_TAG = /^(?:(?:\d{4}\s+)?(?:digital(?:ly)?\s+)?re-?master(?:ed)?(?:\s+\d{4})?(?:\s+version)?|live\s+(?:at|from)\s+.+|(?:\d{4}\s+)?(?:mono|stereo)\s+(?:mix|version)|(?:radio|single|album|extended|original)\s+(?:edit|version|mix)|(?:acoustic|demo)\s+version)$/i;

  function cleanVideoTitle(title, artist) {
    let t = String(title || '').replace(TITLE_NOISE, '').replace(/\s+/g, ' ').trim();
    const given = String(artist || '').replace(/\s*-\s*Topic$/i, '').trim();
    // "OasisVEVO", "Radiohead Official": the channel, named after the artist
    let a = given.replace(/\s*(?:VEVO|Official)$/i, '').trim() || given;
    const same = (x) => !!fold(x) && !!fold(a) && (fold(x) === fold(a) || fold(a).includes(fold(x)) || fold(x).includes(fold(a)));
    // "Artist - Song" (the same artist repeated, as in "Pixies - Pixies - Where Is My Mind?", too)
    for (let i = 0; i < 2; i++) {
      const m = t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
      if (!m) break;
      const left = m[1].trim();
      const right = m[2].trim();
      if (same(left)) t = right;
      else if (same(right)) { t = left; break; } // "In The End - Linkin Park"
      else if (VERSION_TAG.test(right)) { t = left; break; } // "Bohemian Rhapsody - Remastered 2011"
      else if (i === 0 && fold(left)) { a = left; t = right; } // a re-upload: the artist the title names
      else break;
    }
    return { title: t.replace(/\s+[-–—]\s+$/, '').trim() || String(title || '').trim(), artist: a, renamed: a !== given };
  }

  // YouTube Music's radio for a song: the `next` call with playlistId RDAMVM<videoId>. Its queue lists the songs
  // YouTube Music would play after this one (the seed itself first). Only songs of a normal length.
  function parseWatchPlaylist(json, seedId) {
    const tabs = (((((json || {}).contents || {}).singleColumnMusicWatchNextResultsRenderer || {}).tabbedRenderer || {})
      .watchNextTabbedResultsRenderer || {}).tabs;
    const panel = (((((list(tabs)[0] || {}).tabRenderer || {}).content || {}).musicQueueRenderer || {}).content || {}).playlistPanelRenderer;
    const items = list(panel && panel.contents);
    const out = [];
    const seen = new Set();
    for (const it of items) {
      const r = (it && it.playlistPanelVideoRenderer)
        || (it && it.playlistPanelVideoWrapperRenderer && it.playlistPanelVideoWrapperRenderer.primaryRenderer
          && it.playlistPanelVideoWrapperRenderer.primaryRenderer.playlistPanelVideoRenderer);
      if (!r || !VIDEO_ID.test(r.videoId || '') || r.videoId === seedId || seen.has(r.videoId)) continue;
      const title = runsText(r.title).trim();
      // "Artist & Other • Album • 2019" (or "Artist • 49M views • 227K likes" for a video)
      const runs = list(r.longBylineText && r.longBylineText.runs);
      const cut = runs.findIndex((x) => x && x.text === ' • ');
      const artistRuns = cut === -1 ? runs : runs.slice(0, cut);
      const artist = (artistRuns.map((x) => x.text).join('') || runsText(r.shortBylineText)).replace(/\s*-\s*Topic$/i, '').trim();
      const channel = artistRuns.map((x) => x && x.navigationEndpoint && x.navigationEndpoint.browseEndpoint && x.navigationEndpoint.browseEndpoint.browseId)
        .find((id) => typeof id === 'string' && /^UC[\w-]{22}$/.test(id));
      const duration = parseLength(runsText(r.lengthText));
      if (!title || !artist || (duration && (duration < 30 || duration > 600)) || NOT_MUSIC.test(title)) continue;
      const named = cleanVideoTitle(title, artist);
      const thumbs = list(r.thumbnail && r.thumbnail.thumbnails);
      seen.add(r.videoId);
      out.push({
        id: r.videoId,
        title: named.title,
        artist: named.artist,
        ...(channel && !named.renamed ? { artistId: channel } : {}),
        duration,
        thumbnail: (thumbs.length && thumbs[thumbs.length - 1].url) || `https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${r.videoId}`,
        platform: 'youtube',
      });
    }
    return out;
  }

  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const one = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []); // Last.fm sends one item as an object

  // track.getSimilar: [{ title, artist, match (0..1), duration }]
  function parseSimilarTracks(json) {
    const items = one(json && json.similartracks && json.similartracks.track);
    return items.map((t) => ({
      title: String((t && t.name) || '').trim(),
      artist: String((t && t.artist && (t.artist.name || t.artist['#text'])) || '').trim(),
      match: Math.max(0, Math.min(1, num(t && t.match))),
      duration: num(t && t.duration),
    })).filter((t) => t.title && t.artist);
  }

  // artist.getSimilar: [{ name, match (0..1) }]
  function parseSimilarArtists(json) {
    return one(json && json.similarartists && json.similarartists.artist)
      .map((a) => ({ name: String((a && a.name) || '').trim(), match: Math.max(0, Math.min(1, num(a && a.match))) }))
      .filter((a) => a.name);
  }

  // artist.getTopTracks: [{ title, artist }]
  function parseTopTracks(json, fallbackArtist = '') {
    return one(json && json.toptracks && json.toptracks.track).map((t) => ({
      title: String((t && t.name) || '').trim(),
      artist: String((t && t.artist && t.artist.name) || fallbackArtist || '').trim(),
    })).filter((t) => t.title && t.artist);
  }

  // Keeps out blocked artists and songs (library-pages.js: "Queen" also blocks "Queen & David Bowie"), songs whose
  // key or id is in `recent` (just played, or recommended a moment ago) and repeats within the list itself.
  // keyOf(track) gives the artist+title key the caller uses everywhere else.
  function dropUnwanted(tracks, { blocks, recentKeys, recentIds, keyOf } = {}) {
    const keys = recentKeys instanceof Set ? recentKeys : new Set(list(recentKeys));
    const ids = recentIds instanceof Set ? recentIds : new Set(list(recentIds));
    const b = { artists: list(blocks && blocks.artists), songs: list(blocks && blocks.songs) };
    const hasBlocks = b.artists.length > 0 || b.songs.length > 0;
    const key = typeof keyOf === 'function' ? keyOf : (t) => `${lib.nameKey(t.artist)}::${lib.nameKey(t.title)}`;
    const seenKeys = new Set();
    const seenIds = new Set();
    const out = [];
    for (const t of list(tracks)) {
      if (!t || !t.title) continue;
      const k = key(t);
      const id = t.id ? String(t.id) : '';
      if ((k && (keys.has(k) || seenKeys.has(k))) || (id && (ids.has(id) || seenIds.has(id)))) continue;
      if (hasBlocks && lib.isTrackBlocked(b, t)) continue;
      if (k) seenKeys.add(k);
      if (id) seenIds.add(id);
      out.push(t);
    }
    return out;
  }

  // Song radio (#28): one list of candidates per seed song, mixed evenly (one from each seed in turn, best first),
  // without repeats across seeds, without the seeds themselves and without anything in `exclude` (songs the radio
  // already queued). At most `perArtist` songs by one artist, so one seed's artist doesn't take over.
  function mixRadio(perSeed, { limit = 25, exclude, keyOf, perArtist = 3 } = {}) {
    const key = typeof keyOf === 'function' ? keyOf : (t) => `${lib.nameKey(t.artist)}::${lib.nameKey(t.title)}`;
    const ex = exclude || {};
    const exKeys = ex.keys instanceof Set ? ex.keys : new Set(list(ex.keys));
    const exIds = ex.ids instanceof Set ? ex.ids : new Set(list(ex.ids));
    const lists = list(perSeed).map((l) => list(l).filter((t) => t && t.title).slice()
      .sort((a, b) => (Number(b.match) || 0) - (Number(a.match) || 0)));
    const seenKeys = new Set();
    const seenIds = new Set();
    const byArtist = new Map();
    const pos = lists.map(() => 0);
    const out = [];
    let moved = true;
    while (out.length < limit && moved) {
      moved = false;
      for (let s = 0; s < lists.length && out.length < limit; s++) {
        const l = lists[s];
        while (pos[s] < l.length) {
          const t = l[pos[s]++];
          const k = key(t);
          const id = t.id ? String(t.id) : '';
          const a = lib.nameKey(String(t.artist || '').split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)[0]);
          if ((k && (exKeys.has(k) || seenKeys.has(k))) || (id && (exIds.has(id) || seenIds.has(id)))) continue;
          if (a && (byArtist.get(a) || 0) >= perArtist) continue;
          if (k) seenKeys.add(k);
          if (id) seenIds.add(id);
          if (a) byArtist.set(a, (byArtist.get(a) || 0) + 1);
          out.push(t);
          moved = true;
          break;
        }
      }
    }
    return out;
  }

  // ---- autoplay: what follows one song picked from search ----
  // "Song (Slowed + Reverb)", "Song - Live", "Song sped up", "Song (X cover)": the same song again. In brackets or
  // after a dash any of these words marks a version; loose at the end only the ones no song is called.
  const VERSION_WORD = /\b(?:remix|sped|slowed|speed|nightcore|reverb|8d|bass|cover|flip|mashup|instrumental|karaoke|loop(?:ed)?|live|acoustic|piano|guitar|demo|edit|version|mix|remaster(?:ed)?|extended|lyrics?|audio|video|visuali[sz]er|official|clean|explicit|mono|stereo|tiktok|feat\.?|ft\.?|with|prod\.?)(?=\b|\s|$)/i;
  const LOOSE_VERSION = /\s+(?:slowed(?:\s*(?:\+|and|&|n)?\s*reverb)?|sped[ -]?up|nightcore|instrumental|karaoke(?:\s+version)?|official\s+(?:audio|video)|lyrics?(?:\s+video)?)\s*$/i;
  // "Song - Live at Wembley", "Song - Piano Version": everything after the dash says which version it is
  const DASH_VERSION = /^(.+?)\s+[-–—]\s+(?:live(?:\s+(?:at|from|in)\s+.+)?|(?:(?:\d{4}|live|slowed|sped|up|reverb|remix|instrumental|karaoke|acoustic|piano|guitar|demo|radio|single|album|extended|original|edit|version|mix|remaster(?:ed)?|mono|stereo|nightcore|\+|&|and)\s*)+)$/i;
  function baseTitle(title, artist) {
    const tail = String(title || '').match(DASH_VERSION);
    const cleaned = cleanVideoTitle(tail ? tail[1] : title, artist).title;
    let t = cleaned.replace(/\s*[([]([^)\]]*)[)\]]/g, (m, inner) => (VERSION_WORD.test(inner) ? '' : m));
    const dash = t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (dash && VERSION_WORD.test(dash[2])) t = dash[1];
    t = t.replace(LOOSE_VERSION, '').replace(LOOSE_VERSION, '');
    return fold(t) || fold(cleaned) || fold(title);
  }
  // Any upload with the picked song's name counts as that song: covers and re-uploads are the ones to keep out.
  const sameSong = (a, b) => { const x = baseTitle(a.title, a.artist); return !!x && x === baseTitle(b.title, b.artist); };

  // the album in a song's own line on its watch page ("Artist • Album • 2016"), or null for a plain video
  function parseSeedAlbum(json, videoId) {
    let row = null;
    (function walk(n) {
      if (row || !n || typeof n !== 'object') return;
      const r = n.playlistPanelVideoRenderer;
      if (r && r.videoId === videoId) { row = r; return; }
      for (const k of Object.keys(n)) walk(n[k]);
    })(json);
    const run = list(row && row.longBylineText && row.longBylineText.runs)
      .find((x) => /^MPRE/.test((x && x.navigationEndpoint && x.navigationEndpoint.browseEndpoint && x.navigationEndpoint.browseEndpoint.browseId) || ''));
    return run ? { id: run.navigationEndpoint.browseEndpoint.browseId, title: String(run.text || '') } : null;
  }

  // the video itself on its watch page: { id, title, artist, artistId?, duration, thumbnail, url, platform }, or null
  function parseSeedTrack(json, videoId) {
    let row = null;
    (function walk(n) {
      if (row || !n || typeof n !== 'object') return;
      const r = n.playlistPanelVideoRenderer;
      if (r && r.videoId === videoId) { row = r; return; }
      for (const k of Object.keys(n)) walk(n[k]);
    })(json);
    const title = row && runsText(row.title).trim();
    if (!title) return null;
    const runs = list(row.longBylineText && row.longBylineText.runs);
    const cut = runs.findIndex((x) => x && x.text === ' • ');
    const by = cut === -1 ? runs : runs.slice(0, cut);
    const channel = by.map((x) => x && x.navigationEndpoint && x.navigationEndpoint.browseEndpoint && x.navigationEndpoint.browseEndpoint.browseId).find((id) => /^UC[\w-]{22}$/.test(id || ''));
    const thumbs = list(row.thumbnail && row.thumbnail.thumbnails);
    return linkedVideo(videoId, title, by.map((x) => x.text).join('') || runsText(row.shortBylineText), parseLength(runsText(row.lengthText)), thumbs.length ? thumbs[thumbs.length - 1].url : '', channel);
  }
  function linkedVideo(id, title, artist, duration = 0, thumbnail = '', artistId = '') {
    const named = cleanVideoTitle(title, artist);
    return {
      id, title: named.title, artist: named.artist || 'unknown artist', ...(artistId && !named.renamed ? { artistId } : {}), duration,
      thumbnail: /^https:/.test(thumbnail) ? thumbnail : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, url: `https://www.youtube.com/watch?v=${id}`, platform: 'youtube', isCached: false,
    };
  }

  // L = the album, A = the artist's best known, S = similar songs: close to the pick at first, then further away
  const AUTOPLAY_ORDER = 'LALASLSASSLSSASS';
  function buildAutoplay({ seed, album, artist, similar, exclude, blocks, limit = 25 } = {}) {
    const ex = exclude || {};
    const exKeys = new Set(ex.keys || []);
    const lead = (a) => lib.nameKey(String(a || '').split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)[0]);
    const mine = lead(seed && seed.artist);
    const drop = (l) => dropUnwanted(l, { blocks, recentIds: new Set(list(ex.ids).map(String)) })
      .filter((t) => !sameSong(seed || {}, t) && !exKeys.has(`${lib.nameKey(t.artist)}::${lib.nameKey(t.title)}`));
    const far = drop(similar);
    // a similar song by the same artist counts towards the artist's share
    const pools = {
      L: drop(album),
      A: drop(list(artist).concat(far.filter((t) => mine && lead(t.artist) === mine))),
      S: far.filter((t) => !mine || lead(t.artist) !== mine),
    };
    const seen = new Set();
    const perArtist = new Map();
    const take = (p) => {
      while (pools[p].length) {
        const t = pools[p].shift();
        const a = lead(t.artist);
        const k = `${a}::${baseTitle(t.title, t.artist)}`;
        if (seen.has(k)) continue;
        if (p === 'S') {
          if ((perArtist.get(a) || 0) >= 3) continue;
          perArtist.set(a, (perArtist.get(a) || 0) + 1);
        }
        seen.add(k);
        return t;
      }
      return null;
    };
    const out = [];
    for (let i = 0; out.length < limit; i++) {
      const want = AUTOPLAY_ORDER[i] || 'S';
      const t = (want === 'L' ? take('L') || take('A') || take('S') : want === 'A' ? take('A') || take('L') || take('S') : take('S') || take('A') || take('L'));
      if (!t) break;
      out.push(t);
    }
    return out;
  }

  const api = { parseSeedTrack, linkedVideo, baseTitle, sameSong, parseSeedAlbum, buildAutoplay, parseLength, cleanVideoTitle, parseWatchPlaylist, parseSimilarTracks, parseSimilarArtists, parseTopTracks, dropUnwanted, mixRadio };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PhosphorRecommend = api;
})(typeof window !== 'undefined' ? window : globalThis);
