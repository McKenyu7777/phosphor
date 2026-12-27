// What a downloaded song's file should say about it: album, year, track number, genre, cover. Reads answers from
// Deezer and iTunes and picks the entry that really is this song. No network: server.js fetches, test/song-info.test.js.
const lib = require('./library-pages');
const { cleanVideoTitle } = require('./recommend-core');

const lead = (a) => lib.nameKey(String(a || '').split(/\s*(?:,|&|;|\bfeat\.?|\bft\.?|\bx\b)\s*/i)[0]);
const noFeat = (t) => String(t || '').replace(/\s*[([](?:feat\.?|ft\.?|with)\s[^)\]]*[)\]]/gi, '').replace(/\s+(?:feat\.?|ft\.?)\s.*$/i, '');
// a remaster is the same song; "(Live)", "(Slowed)" and "(Remix)" stay in the key and only match themselves
const titleKey = (t) => lib.nameKey(noFeat(t).replace(/\s*[-–([]\s*(?:\d{4}\s+)?(?:digital(?:ly)?\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?\s*[)\]]?\s*$/i, ''));

// the song a download is about: its own name and artist, however the upload was titled
function wanted(track) {
  const n = cleanVideoTitle(track.title, track.artist);
  return { title: n.title, artist: n.artist, duration: Number(track.duration) || 0, album: track.album || '' };
}
// 0 = not this song; higher = more surely it
function score(want, c) {
  if (!c.title || titleKey(c.title) !== titleKey(want.title)) return 0;
  const a = lead(want.artist), b = lead(c.artist);
  if (!a || !b || (a !== b && !lib.nameKey(c.artist).includes(a) && !lib.nameKey(want.artist).includes(b))) return 0;
  const off = want.duration && c.duration ? Math.abs(want.duration - c.duration) : 5;
  if (off > 20) return 0; // a music video may run a little longer; this far off it is another recording
  let s = 100 - off;
  if (want.album && lib.nameKey(want.album) === lib.nameKey(c.album)) s += 30;
  if (/\b(?:greatest hits|best of|hits|now that'?s|party|playlist|karaoke|tribute|top \d+)\b/i.test(c.album)) s -= 25;
  return s;
}
function pick(want, list) {
  let best = null, top = 0;
  for (const c of list) { const s = c ? score(want, c) : 0; if (s > top) { best = c; top = s; } }
  return best;
}

const arr = (v) => (Array.isArray(v) ? v : []);
const fromDeezer = (json) => arr(json && json.data).map((t) => (t && t.id ? {
  source: 'deezer', id: String(t.id), title: t.title || '', artist: (t.artist && t.artist.name) || '', album: (t.album && t.album.title) || '',
  albumId: t.album && t.album.id ? String(t.album.id) : '', duration: Number(t.duration) || 0, cover: (t.album && (t.album.cover_xl || t.album.cover_big)) || '',
} : null)).filter(Boolean);
const fromItunes = (json) => arr(json && json.results).map((t) => (t && t.kind === 'song' ? {
  source: 'itunes', title: t.trackName || '', artist: t.artistName || '', album: String(t.collectionName || '').replace(/ - (?:Single|EP)$/, ''), albumArtist: t.collectionArtistName || t.artistName || '',
  duration: Math.round((Number(t.trackTimeMillis) || 0) / 1000), date: String(t.releaseDate || '').slice(0, 10), genre: t.primaryGenreName || '',
  trackNo: t.trackNumber || 0, trackTotal: t.trackCount || 0, discNo: t.discNumber || 0, discTotal: t.discCount || 0,
  cover: String(t.artworkUrl100 || '').replace(/\/\d+x\d+bb\./, '/1200x1200bb.'),
} : null)).filter(Boolean);

// Deezer's pages for the song and its album add what the search leaves out
function addDeezerDetails(hit, song, album) {
  const s = song && !song.error ? song : {};
  const a = album && !album.error ? album : {};
  const tracks = arr(a.tracks && a.tracks.data);
  return {
    ...hit, date: a.release_date || s.release_date || '', albumArtist: (a.artist && a.artist.name) || hit.artist, genre: (arr(a.genres && a.genres.data)[0] || {}).name || '',
    trackNo: s.track_position || 0, trackTotal: a.nb_tracks || 0, discNo: s.disk_number || 0, discTotal: tracks.reduce((n, t) => Math.max(n, t.disk_number || 0), 0),
    isrc: s.isrc || '', label: a.label || '', bpm: s.bpm > 0 ? s.bpm : 0, artists: arr(s.contributors).map((c) => c && c.name).filter(Boolean),
  };
}

// The tags for the file. The title and artist stay the ones the song is listed and named under, so searching the
// phone finds the same names as in Phosphor.
function buildTags(track, hit, lyrics, cover) {
  const h = hit || {};
  const date = /^\d{4}(-\d\d-\d\d)?$/.test(h.date || '') && !/^0000/.test(h.date) ? h.date.replace(/-00-00$/, '') : '';
  const page = /^https:\/\//.test(track.url || '') && !/\/results\?/.test(track.url) ? track.url : '';
  return {
    title: track.title, artist: track.artist, album: h.album || track.album || '', albumArtist: h.albumArtist || '', date, genre: h.genre || '',
    trackNo: h.trackNo || 0, trackTotal: h.trackTotal || 0, discNo: h.discNo || 0, discTotal: h.discTotal || 0, isrc: h.isrc || '', label: h.label || '', bpm: h.bpm || 0,
    url: page, lyrics: lyrics || '', cover: cover || null,
  };
}

const TIMED = /^\s*\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/m;
// Timed lyrics are kept timed (players that can will follow along); a trimmed or sped-up song gets the words only,
// since the times no longer fit.
function lyricsForFile(text, { timed = true } = {}) {
  let s = String(text || '').replace(/\r\n?/g, '\n').replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '');
  if (!timed || !TIMED.test(s)) s = s.replace(/^\s*(?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*)+/gm, '').replace(/^\[(?:ar|ti|al|by|offset|length|re|ve):[^\]]*\]\s*$/gim, '');
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

module.exports = { wanted, score, pick, fromDeezer, fromItunes, addDeezerDetails, buildTags, lyricsForFile, isTimed: (s) => TIMED.test(String(s || '')) };
