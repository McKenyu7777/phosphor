'use strict';
// A whole download through the server with a stand-in yt-dlp and stand-in Deezer / LRCLIB / cover answers: the saved
// file has to carry its info, lyrics and cover, and the Downloads page has to hear how far it is.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns');

let tools = process.platform !== 'win32';
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); execFileSync('ffprobe', ['-version'], { stdio: 'ignore' }); } catch (e) { tools = false; }

test('downloads carry album, lyrics and cover in every format', { skip: tools ? false : 'needs ffmpeg and ffprobe' }, async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'phosphor-dl-'));
  const out = path.join(home, 'songs');
  fs.mkdirSync(out);
  const fake = path.join(home, 'yt-dlp');
  fs.writeFileSync(fake, `#!${process.execPath}
const a = process.argv; const f = a[a.indexOf('--audio-format') + 1]; const o = a[a.indexOf('-o') + 1].replace('%(ext)s', f).replace(/%%/g, '%');
require('fs').writeFileSync(${JSON.stringify(path.join(home, 'target'))}, a[a.length - 1]);
if (a[a.length - 1].includes('gone')) { console.error('ERROR: [youtube] gone: Video unavailable'); process.exit(1); }
console.log('[download]  12.5% of 3MiB'); console.log('[download] 100% of 3MiB'); console.log('[ExtractAudio] Destination: x');
const enc = { mp3: 'libmp3lame', m4a: 'aac', flac: 'flac', opus: 'libopus', wav: 'pcm_s16le', ogg: 'libvorbis' }[f];
require('child_process').execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=440:d=3', '-ac', '2', '-ar', '48000', '-c:a', enc, o]);
setTimeout(() => {}, 300);
`, { mode: 0o755 });
  const cover = path.join(home, 'c.jpg');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=600x600', '-frames:v', '1', cover]);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=480x360', '-frames:v', '1', path.join(home, 'wide.jpg')]);
  Object.assign(process.env, { PHOSPHOR_DATA_DIR: path.join(home, 'data'), PHOSPHOR_YTDLP: fake, LOCALAPPDATA: home, XDG_CONFIG_HOME: path.join(home, 'cfg') });
  const config = path.join(home, 'cfg', 'phosphor');
  fs.mkdirSync(config, { recursive: true });
  fs.writeFileSync(path.join(config, 'config.json'), JSON.stringify({ downloadDir: out }));

  const answers = (u) => {
    if (u.hostname === 'api.deezer.com' && u.pathname === '/search') return { data: [{ id: 5, title: "White Ferrari", duration: 248, artist: { name: 'Frank Ocean' }, album: { id: 7, title: 'Blonde', cover_xl: 'https://covers.test/x.jpg' } }] };
    if (u.pathname === '/track/5') return { track_position: 14, disk_number: 1, isrc: 'QZABC1600014', release_date: '2016-08-20' };
    if (u.pathname === '/album/7') return { nb_tracks: 17, release_date: '2016-08-20', label: 'Boys', artist: { name: 'Frank Ocean' }, genres: { data: [{ name: 'R&B' }] } };
    if (u.hostname === 'lrclib.net' && u.pathname === '/api/get') return { syncedLyrics: '[00:01.00]made-up line one\n[00:02.00]made-up line two', plainLyrics: 'x' };
    return null;
  };
  const request = (...args) => {
    const o = args.find((x) => x && typeof x === 'object' && !(x instanceof URL)) || {};
    const cb = args.find((x) => typeof x === 'function');
    const u = typeof args[0] === 'string' || args[0] instanceof URL ? new URL(args[0]) : new URL(`https://${o.hostname || o.host}${o.path || '/'}`);
    const req = new EventEmitter();
    const send = () => setImmediate(() => {
      const body = answers(u);
      if (!body) { req.emit('error', new Error('offline')); return; }
      const res = new PassThrough(); res.statusCode = 200; res.headers = {};
      if (cb) cb(res);
      req.emit('response', res); res.end(JSON.stringify(body));
    });
    return Object.assign(req, { write() {}, end: send, setTimeout: () => req, destroy() {} });
  };
  t.mock.method(https, 'request', request);
  t.mock.method(https, 'get', (...a) => { const r = request(...a); r.end(); return r; });
  t.mock.method(dns.promises, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  t.mock.method(globalThis, 'fetch', async (u) => (String(u).startsWith('https://covers.test/') ? new Response(fs.readFileSync(String(u).endsWith('wide.jpg') ? path.join(home, 'wide.jpg') : cover)) : new Response('', { status: 404 })));

  for (const m of ['../server', '../platform']) delete require.cache[require.resolve(m)];
  const { startServer, stopServer, getServerToken } = require('../server');
  const port = await startServer(0);
  const get = (p) => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path: p, headers: { 'x-phosphor-token': getServerToken() } }, (res) => { let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve(JSON.parse(d))); }).on('error', reject));
  const link = (f, extra = '') => `/api/download?url=${encodeURIComponent(`https://www.youtube.com/watch?v=abcdefghij${f.length}`)}&title=White%20Ferrari&artist=Frank%20Ocean&duration=249&format=${f}&quality=0&job=j-${f}${extra}`;
  try {
    for (const f of ['mp3', 'm4a', 'flac', 'opus', 'wav', 'ogg']) {
      const seen = new Set();
      const timer = setInterval(() => get(`/api/download-progress?jobs=j-${f},nope`).then((d) => d.jobs[`j-${f}`] && seen.add(d.jobs[`j-${f}`].phase)).catch(() => {}), 25);
      const r = await get(link(f));
      clearInterval(timer);
      assert.strictEqual(r.success, true, `${f}: ${r.error}`);
      assert.deepStrictEqual(r.info, { album: 'Blonde', year: '2016', cover: true, lyrics: 'timed', tagged: true }, f);
      assert.ok(seen.has('converting') || seen.has('downloading'), `${f}: ${[...seen]}`);
      const file = path.join(out, r.filename);
      const p = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]));
      const tags = Object.fromEntries(Object.entries({ ...(p.format.tags || {}), ...(p.streams[0].tags || {}) }).map(([k, v]) => [k.toLowerCase(), v]));
      assert.strictEqual(tags.album, 'Blonde', f);
      assert.strictEqual(tags.artist, 'Frank Ocean', f);
      assert.match(tags.track, /^14/, f);
      assert.ok(Object.entries(tags).some(([k, v]) => k.startsWith('lyrics') && v.includes('made-up line two')), `${f}: ${Object.keys(tags)}`);
      assert.ok(p.streams.some((s) => s.codec_type === 'video' && s.width === 600), `${f}: no cover`);
      assert.ok(Math.abs(Number(p.format.duration) - 3) < 0.2, f);
    }
    assert.deepStrictEqual(fs.readdirSync(out).sort(), ['flac', 'm4a', 'mp3', 'ogg', 'opus', 'wav'].map((f) => `Frank Ocean - White Ferrari.${f}`), 'nothing left lying around');
    // a recommended song known only from Deezer is one search, never a page of results; without an album cover
    // the video's wide picture is cropped square
    const dz = await get(`/api/download?url=${encodeURIComponent('https://www.youtube.com/results?search_query=x')}&id=dz_74663420&title=Unknown%20Song&artist=Nobody&format=mp3&thumbnail=${encodeURIComponent('https://covers.test/wide.jpg')}`);
    assert.strictEqual(dz.success, true, dz.error);
    assert.strictEqual(fs.readFileSync(path.join(home, 'target'), 'utf8'), 'ytsearch1:Nobody Unknown Song official audio');
    const pic = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', path.join(out, dz.filename)])).streams.find((s) => s.codec_type === 'video');
    assert.deepStrictEqual([pic.width, pic.height], [270, 270]);
    const gone = await get('/api/download?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dgone&title=X&artist=Y&format=mp3');
    assert.strictEqual(gone.success, false);
    assert.match(gone.error, /Video unavailable/);
  } finally { await stopServer(); fs.rmSync(home, { recursive: true, force: true }); }
});
