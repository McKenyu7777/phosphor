'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseM3u, youtubeIdIn, fileFinder } = require('../playlist-file-core');
const one = (inf, file) => { const s = parseM3u(`#EXTM3U\r\n#EXTINF:${inf}\r\n${file}\r\n`, 'x.m3u').songs[0]; return [s.artist, s.title, s.id]; };
test('names, order, YouTube ids and the playlist name', () => {
  const r = parseM3u('\uFEFF#EXTM3U\n#EXTINF:223,PinkPantheress - Capable of love\nMusic/others/Capable of love [DYup43wwDxo].mp3\n\n#EXTINF:171,<unknown> - Kanye West - FATHER (feat. TRAVIS SCOTT)\nMusic/Kanye/Kanye West - FATHER (feat. TRAVIS SCOTT).mp3\nhttp://radio.example.com/live\nhttps://youtu.be/dQw4w9WgXcQ\n', 'Ride_Liquid.m3u');
  assert.strictEqual(r.name, 'Ride Liquid');
  assert.strictEqual(r.skipped, 1);
  assert.deepStrictEqual(r.songs.map((s) => [s.artist, s.title, s.duration, s.id]), [['PinkPantheress', 'Capable of love', 223, 'DYup43wwDxo'], ['Kanye West', 'FATHER (feat. TRAVIS SCOTT)', 171, ''], ['', 'YouTube', 0, 'dQw4w9WgXcQ']]);
});
test('a channel name in the artist tag does not double the artist', () => {
  assert.deepStrictEqual(one('208,Tove Lo - Tove Lo - Habits (Stay High)', 'a/Tove Lo - Habits (Stay High) [oh2LWWORoiM].mp3'), ['Tove Lo', 'Habits (Stay High)', 'oh2LWWORoiM']);
  assert.deepStrictEqual(one('244,ArianaGrandeMusic - Ariana Grande - Into You (Official Audio)', 'x [GB2aPHTDaqU].mp3'), ['Ariana Grande', 'Into You', 'GB2aPHTDaqU']);
  assert.deepStrictEqual(one('164,Sophie Powers - MIA - Sophie Powers (performance video)', 'x [dmapb7ahbqc].mp3'), ['Sophie Powers', 'MIA', 'dmapb7ahbqc']);
  assert.deepStrictEqual(one('254,AIIthatgIitters2l - 505 - Arctic Monkeys', 'x [MrmPDUvKyLs].mp3').slice(0, 2), ['AIIthatgIitters2l', '505 - Arctic Monkeys']);
});
test('files without #EXTINF, Windows paths, and words that only look like an id', () => {
  const r = parseM3u('C:\\Music\\Joji - Glimpse of Us [NgsWGfUlwJI].mp3\nJoji - Run [Performance].mp3', 'mix.m3u8');
  assert.deepStrictEqual(r.songs.map((s) => [s.artist, s.title, s.id]), [['Joji', 'Glimpse of Us', 'NgsWGfUlwJI'], ['Joji', 'Run [Performance]', '']]);
  assert.strictEqual(youtubeIdIn('Song [-K94m2Z1Dbo].mp3'), '-K94m2Z1Dbo');
  assert.strictEqual(youtubeIdIn('Song'), '');
});
test('a song without an id is found among the files on the device', () => {
  const own = fileFinder([{ id: 'l1', name: 'Kanye West - FATHER.mp3', title: 'x', artist: 'Unknown artist' }, { id: 'l2', title: 'Ivy', artist: 'Frank Ocean' }]);
  assert.strictEqual(own({ file: 'Kanye West - FATHER.mp3', title: 'FATHER', artist: 'Kanye West' }).id, 'l1');
  assert.strictEqual(own({ file: 'z.mp3', title: 'ivy', artist: 'Frank Ocean' }).id, 'l2');
  assert.strictEqual(own({ file: 'z.mp3', title: 'nope', artist: '' }), null);
});
