'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readFileInfo } = require('../file-info');
const { writeTags } = require('../tag-writer');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phosphor-info-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const frame = (id, body) => { const h = Buffer.alloc(10); h.write(id, 'latin1'); h.writeUInt32BE(body.length, 4); return Buffer.concat([h, body]); };
const mp3 = (frames) => { const b = Buffer.concat(frames); const n = b.length; return Buffer.concat([Buffer.from('ID3\x03\0\0', 'latin1'), Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]), b, Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(400)]); };
const at = async (name, bytes) => { const f = path.join(dir, name); fs.writeFileSync(f, bytes); return readFileInfo(f); };

test('what Phosphor writes is read back', async () => {
  const sound = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(32), Buffer.from('Xing\0\0\0\x01', 'latin1'), Buffer.from([0, 0, 0x26, 0x4a]), Buffer.alloc(400)]);
  const out = writeTags(new Uint8Array(sound), '.mp3', { title: 'Señorita ✨', artist: 'Someone', album: 'LP', url: 'https://www.youtube.com/watch?v=dMV31MWIjLE', cover: { mime: 'image/jpeg', data: new Uint8Array(300000) } });
  const i = await at('a.mp3', Buffer.from(out.bytes || out));
  assert.deepStrictEqual(i, { title: 'Señorita ✨', artist: 'Someone', album: 'LP', id: 'dMV31MWIjLE', duration: Math.round(0x264a * 1152 / 44100) });
});
test('the address tag wins over a link in the description, also behind a big cover', async () => {
  const desc = frame('TXXX', Buffer.from('\0description\0see https://youtu.be/xTIaZSWZxtM', 'latin1'));
  const purl = frame('TXXX', Buffer.from('\0purl\0https://www.youtube.com/watch?v=-h9lFLSouRs', 'latin1'));
  assert.strictEqual((await at('b.mp3', mp3([desc, purl]))).id, '-h9lFLSouRs');
  assert.strictEqual((await at('c.mp3', mp3([frame('APIC', Buffer.alloc(400000)), purl]))).id, '-h9lFLSouRs');
});
test('files that say nothing, and files that are not music', async () => {
  assert.deepStrictEqual(await at('d.mp3', Buffer.from('hello')), { title: '', artist: '', album: '', id: '', duration: 0 });
  assert.strictEqual((await at('e.mp3', Buffer.alloc(0))).id, '');
});
