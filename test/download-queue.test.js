'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createQueue, pack, unpack } = require('../download-queue-core');
const tick = () => new Promise((r) => setImmediate(r));
const song = (n) => ({ title: n, artist: 'A' });
// a worker whose songs finish when the test says so, and a clock the test moves
function rig(opts = {}) {
  const jobs = new Map();
  const timers = [];
  let t = 0;
  const q = createQueue({
    now: () => t, later: (f, ms) => { const x = { f, at: t + ms }; timers.push(x); return x; }, forget: (x) => { const i = timers.indexOf(x); if (i >= 0) timers.splice(i, 1); },
    worker: (item, o) => new Promise((resolve, reject) => { jobs.set(item.track.title, { resolve, reject, ...o }); o.signal.addEventListener('abort', () => reject(Object.assign(new Error('a'), { name: 'AbortError' }))); }), ...opts,
  });
  const go = async (ms) => { t += ms; for (const x of timers.splice(0)) if (x.at <= t) x.f(); else timers.push(x); await tick(); };
  return { q, jobs, go, st: () => q.list.map((i) => i.status).join(' ') };
}
test('two at a time, in order; the next starts when one ends', async () => {
  const { q, jobs, st } = rig();
  q.add([song('1'), song('2'), song('3')]);
  assert.strictEqual(st(), 'active active waiting');
  jobs.get('1').resolve({ file: 'x' }); await tick();
  assert.strictEqual(st(), 'done active active');
});
test('cancel stops one song only, and it can be retried', async () => {
  const { q, jobs, st } = rig();
  q.add([song('1'), song('2'), song('3')]);
  q.cancel(1); await tick();
  assert.ok(jobs.get('1').signal.aborted);
  assert.strictEqual(st(), 'stopped active active');
  jobs.get('2').resolve(); await tick();
  q.retry(1); await tick();
  assert.strictEqual(st(), 'active done active');
  assert.strictEqual(jobs.get('1').fresh, true);
});
test('pause stops what runs without losing it; resume starts it again', async () => {
  const { q, st } = rig();
  q.add([song('1'), song('2'), song('3')]);
  q.pause(); await tick();
  assert.strictEqual(st(), 'waiting waiting waiting');
  q.add([song('4')]); await tick();
  assert.strictEqual(q.list.filter((i) => i.status === 'active').length, 0);
  q.resume(); await tick();
  assert.strictEqual(st(), 'active active waiting waiting');
});
test('a refusal makes everyone wait, then the song is tried again; a dead link fails at once', async () => {
  const { q, jobs, go, st } = rig({ concurrency: 1, retries: 1 });
  q.add([song('1'), song('2')]);
  jobs.get('1').reject(new Error('HTTP Error 429')); await tick();
  assert.strictEqual(st(), 'waiting waiting');
  await go(60000);
  assert.strictEqual(st(), 'active waiting');
  jobs.get('1').reject(Object.assign(new Error('gone'), { status: 404 })); await tick();
  await go(60000);
  assert.strictEqual(st(), 'failed active');
});
test('removing a running song frees its place, and clear keeps what failed', async () => {
  const { q, jobs, st } = rig({ concurrency: 1, retries: 0 });
  q.add([song('1'), song('2'), song('3')]);
  q.remove(1); await tick();
  assert.strictEqual(st(), 'active waiting');
  jobs.get('2').resolve(); await tick();
  jobs.get('3').reject(new Error('x')); await tick();
  q.clearFinished();
  assert.strictEqual(st(), 'failed');
});
test('the saved list: a half-done song starts over, junk is dropped, ids go on', () => {
  const { q } = rig();
  q.add([song('1'), song('2'), song('3')]);
  const back = unpack(JSON.parse(JSON.stringify([...pack(q.list), null, { id: 'x' }, { id: 9, track: {}, status: 'done' }])));
  assert.deepStrictEqual(back.map((i) => i.status), ['waiting', 'waiting', 'waiting']);
  const r = rig({ items: back, paused: true });
  assert.strictEqual(r.q.add([song('4')])[0].id, 4);
  assert.strictEqual(r.q.open(), 4);
});
