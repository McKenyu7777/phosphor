'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('the intro stands above everything that takes time to load', () => {
  const html = read('index.html');
  const at = (s) => { const i = html.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('id="intro"') < at('src="intro.js"'));
  assert.ok(at('src="intro.js"') < at('href="styles.css"'));
  assert.ok(!/<link[^>]+stylesheet/.test(html.slice(0, html.indexOf('</head>'))), 'a stylesheet in the head keeps the screen empty');
  assert.match(html, /fonts\.googleapis\.com[^>]+media="print"/); // never waited for
  assert.match(read('mobile/build.mjs'), /'intro\.js'/);
});
test('the ready-made shapes are whole', () => {
  const win = {};
  new Function('window', 'document', read('m3shapes.js'))(win, {});
  const S = win.RiffShapes;
  assert.strictEqual(S.count(), 4);
  for (let i = 0; i < 4; i++) { assert.strictEqual(S.profile(i).length, 360); assert.strictEqual(Math.round(Math.max(...S.profile(i))), 160); }
});
