'use strict';
// /api/radio with mode "autoplay" and "/api/spotify-import" for a track, against made-up YouTube Music and Spotify answers
const test = require('node:test');
const assert = require('node:assert');
const https = require('node:https');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
process.env.PHOSPHOR_YTDLP = process.platform === 'win32' ? process.execPath : '/bin/false';

const run = (text, id) => ({ text, ...(id ? { navigationEndpoint: { browseEndpoint: { browseId: id } } } : {}) });
const vid = (n) => `${n}___________`.slice(0, 11);
const UC = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const row = (n, title, artist, album) => ({ playlistPanelVideoRenderer: { videoId: vid(n), title: { runs: [run(title)] }, lengthText: { runs: [run('3:30')] },
  longBylineText: { runs: [run(artist, UC), run(' • '), ...(album ? [run(album, 'MPREb_blonde')] : [run('Album')]), run(' • '), run('2016')] } } });
const listRow = (n, title, artist) => ({ musicResponsiveListItemRenderer: { playlistItemData: { videoId: vid(n) }, fixedColumns: [{ musicResponsiveListItemFixedColumnRenderer: { text: { runs: [run('3:10')] } } }],
  flexColumns: [title, artist].map((t) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs: t ? [run(t, t === artist ? UC : '')] : [] } } })) } });
const watch = { contents: { singleColumnMusicWatchNextResultsRenderer: { tabbedRenderer: { watchNextTabbedResultsRenderer: { tabs: [{ tabRenderer: { content: { musicQueueRenderer: { content: { playlistPanelRenderer: { contents: [
  row('seed', 'White Ferrari', 'Frank Ocean', 'Blonde'), row('slow', 'White Ferrari (slowed + reverb)', 'chill vibes'), row('r1', 'Get You', 'Daniel Caesar'), row('r2', 'Best to You', 'Blood Orange'),
] } } } } } }] } } } } };
const album = { contents: { x: [listRow('a1', 'Nikes'), listRow('a2', 'White Ferrari'), listRow('a3', 'Self Control'), listRow('a4', 'Nights')] } };
const S = '2LMkwUfqC6S6s6qDVlEuzV';
const spotifyPage = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: { type: 'track', name: 'White Ferrari', artists: [{ name: 'Frank Ocean' }], duration: 248906 } } } } } })}</script></html>`;

function fakeRequest(a, b, c) {
  const opts = typeof a === 'object' && !(a instanceof URL) ? a : typeof b === 'object' ? b : {};
  const cb = [a, b, c].find((x) => typeof x === 'function');
  const url = typeof a === 'string' || a instanceof URL ? new URL(a) : new URL(`https://${opts.hostname || opts.host}${opts.path || '/'}`);
  const req = new EventEmitter();
  let sent = '';
  const answer = () => setImmediate(() => {
    let body = null;
    if (url.hostname === 'music.youtube.com') {
      const p = JSON.parse(sent || '{}');
      if (url.pathname.endsWith('/next')) body = JSON.stringify(watch);
      else if (url.pathname.endsWith('/browse') && p.browseId === 'MPREb_blonde') body = JSON.stringify(album);
    } else if (url.hostname === 'open.spotify.com' && url.pathname === `/embed/track/${S}`) body = spotifyPage;
    else if (url.pathname === '/oembed') body = url.search.includes('cardcardcar') ? JSON.stringify({ title: 'Joji - PIXELATED KISSES (Official Video)', author_name: '88rising' }) : 'Not Found';
    if (body === null) { req.emit('error', new Error('offline')); return; }
    const res = new PassThrough();
    res.statusCode = 200; res.headers = {};
    if (cb) cb(res);
    req.emit('response', res);
    res.end(body);
  });
  Object.assign(req, { write: (d) => { sent += d; }, end: (d) => { if (d) sent += d; answer(); }, setTimeout: () => req, destroy: () => {}, setHeader: () => {} });
  return req;
}

test('autoplay and Spotify song links through the server', async (t) => {
  t.mock.method(https, 'request', fakeRequest);
  t.mock.method(https, 'get', (...a) => { const r = fakeRequest(...a); r.end(); return r; });
  const { startServer, stopServer, getServerToken } = require('../server');
  const port = await startServer(0);
  const call = (method, path, body) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path, method, headers: { 'Content-Type': 'application/json', 'x-phosphor-token': getServerToken() } }, (res) => { let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d })); });
    r.on('error', reject);
    r.end(body ? JSON.stringify(body) : undefined);
  });
  try {
    const radio = await call('POST', '/api/radio', { mode: 'autoplay', limit: 10, seeds: [{ id: vid('seed'), title: 'White Ferrari', artist: 'Frank Ocean', platform: 'youtube' }] });
    assert.strictEqual(radio.status, 200, radio.body);
    const names = JSON.parse(radio.body).tracks.map((s) => `${s.artist} - ${s.title}`);
    assert.strictEqual(names[0], 'Frank Ocean - Nikes');
    assert.ok(names.includes('Frank Ocean - Self Control') && names.includes('Daniel Caesar - Get You'), names.join(' | '));
    assert.ok(!names.some((n) => /white ferrari/i.test(n)), names.join(' | '));

    const song = await call('GET', `/api/spotify-import?url=${encodeURIComponent(`https://open.spotify.com/intl-de/track/${S}?si=1`)}`);
    assert.strictEqual(song.status, 200, song.body);
    assert.deepStrictEqual(JSON.parse(song.body).tracks, [{ title: 'White Ferrari', artist: 'Frank Ocean', duration: 249 }]);

    // a single YouTube link is read without yt-dlp: from YouTube Music, or the video's public card when it has none
    const link = async (id) => JSON.parse((await call('GET', `/api/playlist-import?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`)).body);
    const one = await link(vid('seed'));
    assert.strictEqual(one.success, true, one.error);
    assert.deepStrictEqual([one.tracks.length, one.tracks[0].title, one.tracks[0].artist, one.tracks[0].duration, one.tracks[0].id], [1, 'White Ferrari', 'Frank Ocean', 210, vid('seed')]);
    const upload = await link('cardcardcar');
    assert.deepStrictEqual([upload.tracks[0].title, upload.tracks[0].artist], ['PIXELATED KISSES', 'Joji']);
    const gone = await link('gonegonegon');
    assert.strictEqual(gone.success, false);
    assert.ok(gone.error);
  } finally { await stopServer(); }
});
