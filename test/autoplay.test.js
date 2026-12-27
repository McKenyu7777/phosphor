'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { baseTitle, sameSong, buildAutoplay, parseSeedAlbum } = require('../recommend-core');
const t = (artist, title, id = '') => ({ artist, title, id });
const seed = t('Frank Ocean', 'White Ferrari', 'seedseedsee');

test('baseTitle folds the versions of a song into one', () => {
  for (const v of ['White Ferrari', 'White Ferrari (Slowed + Reverb)', 'White Ferrari - Live', 'white ferrari [Lyrics]', 'White Ferrari (Official Audio)',
    'White Ferrari sped up', 'White Ferrari (Jacob Collier Cover)', 'White Ferrari - Piano Version', 'White Ferrari Instrumental']) assert.strictEqual(baseTitle(v, 'Frank Ocean'), 'whiteferrari', v);
  assert.strictEqual(baseTitle('Frank Ocean - White Ferrari (slowed)', 'chill vibes'), 'whiteferrari');
  // words that only look like versions stay part of the name
  assert.notStrictEqual(baseTitle('Live Forever', 'Oasis'), baseTitle('Forever', 'Drake'));
  assert.strictEqual(baseTitle('Cover Me Up', 'Jason Isbell'), 'covermeup');
  assert.strictEqual(baseTitle('Ivy (feat. Someone)', 'X'), 'ivy');
  assert.ok(baseTitle('(Remix)', 'X'));
});

test('sameSong: a cover or re-upload of the seed is the seed, another song by the artist is not', () => {
  assert.ok(sameSong(seed, t('chill vibes', 'Frank Ocean - White Ferrari (slowed)')));
  assert.ok(sameSong(seed, t('Some Kid', 'White Ferrari (cover)')));
  assert.ok(!sameSong(seed, t('Frank Ocean', 'Ivy')));
});

test('after a searched song: the album and the artist first, no other version of it, then similar songs', () => {
  const album = [t('Frank Ocean', 'Nikes', 'a1'), t('Frank Ocean', 'White Ferrari', 'a2'), t('Frank Ocean', 'Ivy', 'a3'), t('Frank Ocean', 'Self Control', 'a4'), t('Frank Ocean', 'Nights', 'a5')];
  const artist = [t('Frank Ocean', 'Thinkin Bout You', 'b1'), t('Frank Ocean', 'White Ferrari (Live)', 'b2'), t('Frank Ocean', 'Nights', 'b3'), t('Frank Ocean', 'Lost', 'b4'), t('Frank Ocean', 'Chanel', 'b5')];
  const similar = [t('x', 'White Ferrari (slowed)', 'c0'), ...Array.from({ length: 30 }, (_, i) => t(`Sim ${i >> 1}`, `Song ${i}`, `s${i}`))];
  const out = buildAutoplay({ seed, album, artist, similar, limit: 25 });
  assert.strictEqual(out.length, 25);
  assert.ok(out.slice(0, 3).every((s) => s.artist === 'Frank Ocean'));
  assert.ok(!out.some((s) => /white ferrari/i.test(s.title)));
  assert.strictEqual(out.filter((s) => s.title === 'Nights').length, 1);
  // it drifts: the last ten are other artists
  assert.ok(out.slice(-10).every((s) => s.artist !== 'Frank Ocean'));
});

test('missing sources never leave gaps, and what was queued or blocked stays out', () => {
  assert.deepStrictEqual(buildAutoplay({ seed, similar: [t('A', '1'), t('B', '2')] }).map((s) => s.title), ['1', '2']);
  assert.deepStrictEqual(buildAutoplay({ seed }), []);
  const out = buildAutoplay({ seed, artist: [t('Frank Ocean', 'Ivy', 'z1'), t('Frank Ocean', 'Lost', 'z2')], similar: [t('Q', 'K', 'z3')], exclude: { ids: ['z1'] }, blocks: { artists: ['Q'], songs: [] } });
  assert.deepStrictEqual(out.map((s) => s.title), ['Lost']);
});

test('parseSeedAlbum reads the album a song is on from its watch page', () => {
  const json = { contents: { x: [{ playlistPanelVideoRenderer: { videoId: 'seedseedsee', longBylineText: { runs: [
    { text: 'Frank Ocean', navigationEndpoint: { browseEndpoint: { browseId: 'UCaaaaaaaaaaaaaaaaaaaaaa' } } }, { text: ' • ' },
    { text: 'Blonde', navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_1234' } } }, { text: ' • ' }, { text: '2016' }] } } }] } };
  assert.deepStrictEqual(parseSeedAlbum(json, 'seedseedsee'), { id: 'MPREb_1234', title: 'Blonde' });
  assert.strictEqual(parseSeedAlbum(json, 'other'), null);
  assert.strictEqual(parseSeedAlbum(null, 'other'), null);
});
