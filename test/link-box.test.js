'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseMusicLink, parseSpotifyTrack } = require('../link-box-core');
const S = '2LMkwUfqC6S6s6qDVlEuzV';
const kind = (l) => { const r = parseMusicLink(l); return r && `${r.service} ${r.kind} ${r.id}`; };

test('Spotify links, with everything the share button adds', () => {
  for (const l of [`https://open.spotify.com/track/${S}`, `https://open.spotify.com/intl-de/track/${S}?si=abc123`, `open.spotify.com/embed/track/${S}`, ` spotify:track:${S} `]) assert.strictEqual(kind(l), `spotify track ${S}`, l);
  assert.strictEqual(kind(`https://open.spotify.com/album/${S}?si=x`), `spotify album ${S}`);
  assert.strictEqual(kind(`https://open.spotify.com/playlist/${S}`), `spotify playlist ${S}`);
  assert.strictEqual(kind(`https://open.spotify.com/artist/${S}`), null);
});
test('YouTube links', () => {
  for (const l of ['https://youtu.be/dQw4w9WgXcQ?si=zz', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube.com/shorts/dQw4w9WgXcQ']) assert.strictEqual(kind(l), 'youtube track dQw4w9WgXcQ', l);
  assert.strictEqual(kind('https://music.youtube.com/playlist?list=OLAK5uy_abcdefgh'), 'youtube album OLAK5uy_abcdefgh');
  assert.strictEqual(kind('https://www.youtube.com/playlist?list=PLabcdefghijk'), 'youtube playlist PLabcdefghijk');
  assert.strictEqual(parseMusicLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghijk').list, 'PLabcdefghijk');
  assert.strictEqual(parseMusicLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ').list, undefined);
});
test('anything else is not a link, so the search box still searches it', () => {
  for (const l of ['', null, 'frank ocean white ferrari', 'youtube.com', 'https://evil.com/open.spotify.com/track/' + S, 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ', 'https://spotify.com']) assert.strictEqual(parseMusicLink(l), null, String(l));
});
test('a Spotify track page', () => {
  assert.deepStrictEqual(parseSpotifyTrack({ name: 'White Ferrari', artists: [{ name: 'Frank Ocean' }], duration: 248906 }), { title: 'White Ferrari', artist: 'Frank Ocean', duration: 249 });
  assert.strictEqual(parseSpotifyTrack(null), null);
});
test('many links at once: any separator, no repeats, other addresses reported', () => {
  const { parseMusicLinks } = require('../link-box-core');
  const r = parseMusicLinks(`listen: https://youtu.be/dQw4w9WgXcQ?si=1, https://open.spotify.com/track/${S}?si=2
1. https://www.youtube.com/watch?v=dQw4w9WgXcQ
https://open.spotify.com/album/${S}https://www.youtube.com/playlist?list=PLabcdefghijk.
https://example.com/x (https://soundcloud.com/a/b)`);
  assert.deepStrictEqual(r.links.map((l) => `${l.service} ${l.kind}`), ['youtube track', 'spotify track', 'spotify album', 'youtube playlist']);
  assert.deepStrictEqual(r.bad, ['https://example.com/x', 'https://soundcloud.com/a/b']);
  assert.deepStrictEqual(parseMusicLinks('frank ocean white ferrari'), { links: [], bad: [] });
  assert.deepStrictEqual(parseMusicLinks(null), { links: [], bad: [] });
});
