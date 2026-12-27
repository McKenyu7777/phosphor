'use strict';
const test = require('node:test');
const assert = require('node:assert');
const M = require('../mobile/device-music');
const s = (path, x = {}) => ({ path, uri: 'content://media/external/audio/media/1', title: 't', artist: 'a', duration: 200, size: 5, ...x });
test('folders: counted, biggest first, voice notes left out, readable names', () => {
  const list = M.folders([s('/storage/emulated/0/Music/OPM/a.mp3'), s('/storage/emulated/0/Music/OPM/b.mp3'), s('/storage/1A2B-3C4D/Songs/c.flac'), s('/storage/emulated/0/x.mp3'), s('/storage/emulated/0/WhatsApp/n.opus', { duration: 4 }), null, {}]);
  assert.deepStrictEqual(list.map((f) => [f.name, f.count]), [['Music/OPM', 2], ['Phone storage', 1], ['SD card/Songs', 1]]);
});
test('songs of the chosen folders only, named from the file when they have no tags', () => {
  const got = M.songsIn([s('/m/a/Joji - Glimpse of Us.mp3', { artist: '', title: 'Joji - Glimpse of Us' }), s('/m/a/b/deeper.mp3'), s('/m/a/02 - Ivy.m4a', { title: 'Ivy', artist: 'Frank Ocean', album: 'Blonde' })], ['/m/a']);
  assert.deepStrictEqual(got.map((x) => [x.artist, x.title, x.album, x.ext]), [['Joji', 'Glimpse of Us', '', 'mp3'], ['Frank Ocean', 'Ivy', 'Blonde', 'm4a']]);
});
