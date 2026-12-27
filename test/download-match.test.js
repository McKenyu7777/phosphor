'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { compareDownloads, unique } = require('../download-match-core');
const t = (artist, title, id, x = {}) => ({ artist, title, id, platform: 'youtube', url: `https://www.youtube.com/watch?v=${id}`, ...x });
const names = (l) => l.map((s) => s.title);

test('each side gets what only the other one has', () => {
  const r = compareDownloads([t('A', 'one', '1'), t('A', 'two', '2')], [t('A', 'two', '2'), t('A', 'three', '3')]);
  assert.deepStrictEqual(names(r.missingHere), ['three']);
  assert.deepStrictEqual(names(r.missingThere), ['one']);
});
test('the same song from another upload is not missing, a different version is', () => {
  const r = compareDownloads([t('Frank Ocean', 'White Ferrari', '1')], [t('Frank Ocean - Topic', 'White Ferrari (Official Audio)', '9'), t('Frank Ocean', 'White Ferrari (Slowed)', '8')]);
  assert.deepStrictEqual(names(r.missingHere), ['White Ferrari (Slowed)']);
  assert.deepStrictEqual(r.missingThere, []);
});
test('in step, empty and broken lists', () => {
  assert.deepStrictEqual(compareDownloads([], []), { missingHere: [], missingThere: [] });
  assert.deepStrictEqual(compareDownloads(null, 'x'), { missingHere: [], missingThere: [] });
  assert.strictEqual(unique([null, 5, {}, t('A', 'a', '1', { platform: 'local' }), t('A', 'a', '1'), t('A', 'A', '1')]).length, 1);
});
test('only plain song details are accepted from the other device', () => {
  const [s] = unique([{ ...t('A', 'a', '1'), url: 'file:///etc/passwd', thumbnail: 'javascript:alert(1)', evil: 1, platform: 'zzz' }]);
  assert.deepStrictEqual(s, { id: '1', title: 'a', artist: 'A', platform: 'youtube', url: '', thumbnail: '' });
});
const { inventory, gettable } = require('../download-match-core');
test('files count as downloads whatever app saved them, newest first, and keep when they came', () => {
  const pc = inventory([t('A', 'old', 'aaaaaaaaaa1', { added: 100 }), t('A', 'new', 'aaaaaaaaaa2', { added: 900 }), { title: 'noid', artist: 'A', have: true, added: 5 }, { title: 'named', artist: 'A', have: true, added: 7 }], [t('A', 'named', 'aaaaaaaaaa3')]);
  assert.deepStrictEqual(pc.map((s) => [s.title, s.id, s.added]), [['old', 'aaaaaaaaaa1', 100], ['new', 'aaaaaaaaaa2', 900], ['noid', '', 5], ['named', 'aaaaaaaaaa3', 7]]);
  const r = compareDownloads([], pc);
  assert.deepStrictEqual(names(r.missingHere), ['new', 'old', 'named']); // nobody can fetch the one without a video
});
test('a file without a video still counts as there', () => {
  assert.deepStrictEqual(compareDownloads([{ title: 'one', artist: 'A', have: true }], [t('A', 'one', '1')]).missingHere, []);
  assert.deepStrictEqual(gettable([{ title: 'x', artist: '', id: 'nope', url: '' }]), []);
});
