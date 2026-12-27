'use strict';
// /api/library-scan as it runs inside the phone app: songs are kept by their address, never copied or deleted
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');
const crypto = require('node:crypto');

// the route itself, cut out of server.js (the whole server needs the phone's shims to run in phone mode)
const from = src.indexOf("  if (parsedUrl.pathname === '/api/library-scan'");
const route = src.slice(from, src.indexOf("  if (parsedUrl.pathname === '/api/library-update'", from));
const run = (libraryIndex, payload, phone = true) => {
  let out; const on = {};
  const req = { method: 'POST', on: (e, f) => { on[e] = f; } };
  const res = { writeHead: (s) => { out = { status: s }; }, end: (b) => Object.assign(out, JSON.parse(b)) };
  new Function('parsedUrl', 'req', 'res', 'libraryIndex', 'STREAM_VIA_CACHE', 'safeJsonParse', 'crypto', 'hasOwn', 'saveLibraryIndex', 'path', route)(
    { pathname: '/api/library-scan' }, req, res, libraryIndex, phone, (s, d) => { try { return JSON.parse(s); } catch (e) { return d; } }, crypto, (o, k) => Object.prototype.hasOwnProperty.call(o, k), () => {}, require('node:path'));
  on.data(JSON.stringify(payload)); on.end();
  return out;
};
const song = (n, x = {}) => ({ uri: `content://media/external/audio/media/${n}`, path: `/m/${n}.mp3`, title: `S${n}`, artist: 'A', album: 'B', duration: 200, ext: 'mp3', added: 1700000000, ...x });

test('new songs come in once, missing ones go, copied files stay', () => {
  const index = { local_copied: { id: 'local_copied', file: 'local_aaaaaaaaaaaa.mp3' } };
  assert.strictEqual(run(index, { items: [song(1), song(2)] }).added, 2);
  const id = Object.keys(index).find((k) => index[k].title === 'S1');
  // renumbered by Android: same song, new address
  const again = run(index, { items: [song(1, { uri: 'content://media/external/audio/media/77' })] });
  assert.deepStrictEqual([again.added, again.removed, index[id].uri.endsWith('/77'), !!index.local_copied, Object.keys(index).length], [0, 1, true, true, 2]);
});
test('a song taken out stays out until its folder is picked again', () => {
  const index = {};
  run(index, { items: [song(1)] });
  const id = Object.keys(index)[0];
  index[id].hidden = true;
  run(index, { items: [song(1)] });
  assert.strictEqual(index[id].hidden, true);
  assert.strictEqual(run(index, { items: [song(1)], picked: true }).added, 1);
  assert.strictEqual(index[id].hidden, undefined);
});
test('only addresses of the phone\'s music are taken, and only on phones', () => {
  const index = {};
  run(index, { items: [song(1, { uri: 'file:///data/x' }), song(2, { uri: 'content://contacts/1' }), null] });
  assert.deepStrictEqual(index, {});
  assert.strictEqual(run(index, { items: [song(1)] }, false).status, 400);
});
test('a YouTube song plays from the file saved from that video', () => {
  const at = src.indexOf('let ownFiles = null;');
  const make = new Function('libraryIndex', 'youtubeIdIn', 'fs', 'path', 'LIBRARY_DIR', `${src.slice(at, src.indexOf('function saveLibraryIndex', at))}; return ownFileOf;`);
  const own = make({ a: { id: 'a', uri: 'content://media/1', name: 'Real [6s3-N3TnWKw].mp3' }, b: { id: 'b', uri: 'content://media/2', name: 'x [AFaxRI-9iWM].mp3', hidden: true } }, require('../playlist-file-core').youtubeIdIn, fs, require('node:path'), '/x');
  assert.deepStrictEqual([own('6s3-N3TnWKw').id, own('AFaxRI-9iWM'), own('')], ['a', null, null]);
});
