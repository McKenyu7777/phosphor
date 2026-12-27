'use strict';
const test = require('node:test');
const assert = require('node:assert');
const I = require('../song-info');
const dz = (title, artist, album, duration, id = 1) => ({ id, title, duration, artist: { name: artist }, album: { id: 9, title: album, cover_xl: 'https://c/x.jpg' } });
const find = (track, list) => { const h = I.pick(I.wanted(track), I.fromDeezer({ data: list })); return h && h.album; };

test('the album of the song itself, not of a cover, a live take or a hits collection', () => {
  const list = [dz('White Ferrari (Live)', 'Frank Ocean', 'Live', 249), dz('White Ferrari', 'Some Kid', 'Covers', 249), dz('White Ferrari', 'Frank Ocean', 'Best Of 2016', 249), dz('White Ferrari', 'Frank Ocean', 'Blonde', 248)];
  assert.strictEqual(find({ title: 'White Ferrari', artist: 'Frank Ocean', duration: 249 }, list), 'Blonde');
  assert.strictEqual(find({ title: 'Frank Ocean - White Ferrari (Official Audio)', artist: 'BlondedVEVO', duration: 250 }, list), 'Blonde');
  assert.strictEqual(find({ title: 'White Ferrari (Live)', artist: 'Frank Ocean', duration: 249 }, list), 'Live');
});
test('no answer is better than a wrong one', () => {
  assert.strictEqual(find({ title: 'White Ferrari (Slowed)', artist: 'Frank Ocean', duration: 300 }, [dz('White Ferrari', 'Frank Ocean', 'Blonde', 248)]), null);
  assert.strictEqual(find({ title: 'Hello', artist: 'Adele', duration: 295 }, [dz('Hello', 'Lionel Richie', 'X', 250)]), null);
  assert.strictEqual(find({ title: 'Hello', artist: 'Adele', duration: 295 }, []), null);
  assert.deepStrictEqual(I.fromDeezer(null), []);
  assert.deepStrictEqual(I.fromItunes({ results: [null, {}] }), []);
});
test('features and remasters are the same song', () => {
  assert.strictEqual(find({ title: 'Get You (feat. Kali Uchis)', artist: 'Daniel Caesar', duration: 278 }, [dz('Get You', 'Daniel Caesar', 'Freudian', 278)]), 'Freudian');
  assert.strictEqual(find({ title: 'Africa', artist: 'TOTO', duration: 295 }, [dz('Africa - 2019 Remaster', 'Toto', 'Toto IV', 295)]), 'Toto IV');
});
test('tags keep the name the song is listed under and drop bad dates and search addresses', () => {
  const t = I.buildTags({ title: 'A', artist: 'B', url: 'https://www.youtube.com/results?search_query=x' }, { album: 'C', date: '0000-00-00', trackNo: 3 }, 'words', null);
  assert.deepStrictEqual([t.title, t.artist, t.album, t.date, t.url, t.trackNo, t.lyrics], ['A', 'B', 'C', '', '', 3, 'words']);
});
test('lyrics: timed ones stay timed, a trimmed song gets the words only', () => {
  const l = '[ar:X]\n[00:01.20]<00:01.20>one <00:02.00>two\n[00:05.00]three';
  assert.strictEqual(I.lyricsForFile(l), '[ar:X]\n[00:01.20]one two\n[00:05.00]three');
  assert.strictEqual(I.lyricsForFile(l, { timed: false }), 'one two\nthree');
  assert.strictEqual(I.lyricsForFile('a\r\n\r\n\r\nb'), 'a\n\nb');
  assert.strictEqual(I.lyricsForFile(null), '');
});
