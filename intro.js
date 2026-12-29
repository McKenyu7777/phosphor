// The intro is the loading screen. The dash's gauge does its lamp test, climbs while the app really loads, and when
// everything behind it stands still it moves to its place on the dash. Movement is CSS on transforms and opacity
// only, so it stays smooth while the app's own start keeps the page busy.
(() => {
  const box = document.getElementById('intro');
  if (!box) return;
  const root = document.documentElement;
  const read = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const phone = !!document.querySelector('meta[name="viewport-desktop"]'); // written by mobile/build.mjs
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || read('phosphor_adv_reduce_motion') === 'true' || /^(1|true)$/.test(read('phosphor_perf_mode'));
  const born = performance.now();
  const LEAST = calm ? 500 : 1700; // ms; the gauge needs this long to be read as one movement
  const SETTLE = 3500; // the longest wait for songs and covers from the internet once the app itself is up
  const LIMIT = 12000; // whatever happens, the app is shown after this
  const RED = '#ff4a2e', REDLINE = 0.84;

  root.classList.add('intro-on');
  if (calm) box.classList.add('calm');
  const ink = /^(#[0-9a-f]{6}|hsl\([\d .%]+\))$/i.test(read('phosphor_dl_intro_ink')) ? read('phosphor_dl_intro_ink') : '#2ff0cf';
  box.style.setProperty('--ink', ink);

  // ---------- the gauge: the same columns as the dash draws (shape and block in vfd.js) ----------
  const W = phone ? innerWidth - 32 : Math.round(Math.min(660, innerWidth * 0.6)), H = phone ? 78 : 112;
  const gauge = box.querySelector('.intro-gauge');
  gauge.style.width = `${W}px`;
  gauge.style.height = `${H}px`;
  function draw(lit) {
    const r = Math.min(2, devicePixelRatio || 1), w = Math.round(W * r), h = Math.round(H * r);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    const pitch = (phone ? 9 : 11) * r, foot = 15 * r, seg = (phone ? 5 : 5.5) * r, gap = 2 * r, bw = pitch - 3 * r, s = 2 * r;
    const n = Math.max(8, Math.floor((w - 12 * r) / pitch));
    for (const red of [false, true]) {
      x.beginPath();
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        if ((t >= REDLINE) !== red) continue;
        const segs = Math.max(2, Math.floor((h - foot) * (0.26 + 0.74 * Math.pow(t, 0.62)) / (seg + gap)));
        for (let j = 0; j < segs; j++) {
          const y = h - foot - (j + 1) * (seg + gap) + gap, X = i * pitch + j * (seg + gap) * 0.12;
          x.moveTo(X + s, y); x.lineTo(X + bw + s, y); x.lineTo(X + bw, y + seg); x.lineTo(X, y + seg); x.closePath();
        }
      }
      x.fillStyle = x.strokeStyle = red ? RED : ink;
      if (lit) { x.globalAlpha = 0.28; x.lineWidth = 4 * r; x.stroke(); x.globalAlpha = 1; } else x.globalAlpha = 0.12;
      x.fill();
    }
    return c;
  }
  const lit = document.createElement('div');
  lit.className = 'intro-lit';
  const bars = draw(true);
  lit.append(bars);
  const test = draw(true);
  test.className = 'intro-test';
  gauge.append(draw(false), lit, test);
  // the window slides over bars that stand still
  function fill(part, ms, ease = 'cubic-bezier(.2,.7,.3,1)') {
    for (const [e, x] of [[lit, part - 1], [bars, 1 - part]]) {
      e.style.transition = calm || !ms ? 'none' : `transform ${ms}ms ${ease}`;
      e.style.transform = `translateX(${x * 100}%)`;
    }
  }
  fill(0, 0);
  // the app scales itself to the window while it starts (Electron's zoom shows in devicePixelRatio); the intro keeps
  // the size it began with
  const density = devicePixelRatio || 1;
  function keepSize() {
    const z = (parseFloat(getComputedStyle(root).zoom) || 1) * (parseFloat(getComputedStyle(document.body).zoom) || 1) * ((devicePixelRatio || 1) / density);
    box.style.zoom = z === 1 ? '' : String(1 / z);
  }
  const eyeZoom = new MutationObserver(keepSize);
  for (const e of [root, document.body]) eyeZoom.observe(e, { attributes: true, attributeFilter: ['style', 'class'] });
  addEventListener('resize', keepSize);
  const after = (ms) => new Promise((r) => setTimeout(r, ms));
  const times = {};
  const mark = (k) => { times[k] = Math.round(performance.now() - born); };

  // ---------- loading ----------
  // each step really happened; the long glide towards the next one shows that it goes on
  let step = 0;
  const reach = (part, ms) => { if (part > step) { step = part; fill(part, ms); } };
  setTimeout(() => reach(0.3, 1400), calm ? 0 : 560);
  const parsed = new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
  parsed.then(() => { mark('page'); setTimeout(() => reach(0.55, 1200), Math.max(0, 760 - (performance.now() - born))); });
  const up = new Promise((r) => { if (window.PhosphorCore) r(); else addEventListener('phosphor:ready', () => setTimeout(r, 0), { once: true }); });
  up.then(() => { mark('app'); setTimeout(() => reach(0.8, 1600), Math.max(0, 900 - (performance.now() - born))); });

  const onScreen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
  async function settled() {
    if (document.fonts) await Promise.race([Promise.all(['400 16px Barlow', '500 16px Barlow', '600 16px Barlow', '600 16px "Barlow Condensed"', '500 16px "Barlow Condensed"'].map((f) => document.fonts.load(f).catch(() => {}))), after(1500)]);
    mark('fonts');
    const page = document.querySelector('.main-content');
    if (!page) return;
    let last = performance.now();
    const eye = new MutationObserver(() => { last = performance.now(); });
    eye.observe(page, { childList: true, subtree: true });
    const until = performance.now() + SETTLE;
    while (performance.now() < until && !skip) {
      await after(90);
      if (performance.now() - last < 280) continue;
      if ([...page.querySelectorAll('[class*="skeleton"], .wave-spinner, .m3-spinner, .home-loading')].some(onScreen)) continue;
      if ([...document.images].some((i) => i.src && !i.complete && onScreen(i))) continue;
      break;
    }
    eye.disconnect();
    mark('settled');
  }
  let skip = false; // a press once the app is up: no more waiting for the internet
  box.addEventListener('pointerdown', () => { if (window.PhosphorCore) skip = true; });

  // ---------- handing over ----------
  async function reveal() {
    mark('reveal');
    if (document.hidden) { done(); return; }
    if (calm) { box.style.transition = 'opacity .2s'; box.style.opacity = '0'; await after(220); done(); return; }
    step = 1;
    fill(1, 380, 'cubic-bezier(.3,0,.2,1)');
    await after(470);
    const spot = document.getElementById('vfd-tach');
    const to = spot && spot.getBoundingClientRect();
    const at = gauge.getBoundingClientRect();
    const k = at.width / W || 1; // screen pixels to a pixel in here
    root.classList.remove('intro-on');
    const quick = { duration: 620, easing: 'cubic-bezier(.3,0,.1,1)', fill: 'forwards' };
    box.querySelector('.intro-name').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    box.querySelector('.intro-back').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, delay: 160, easing: 'ease-in-out', fill: 'forwards' });
    if (to && to.width > 40 && to.height > 20) {
      root.classList.add('intro-dock');
      gauge.animate([{ transform: 'none' }, { transform: `translate(${(to.left - at.left) / k}px, ${(to.top - at.top) / k}px) scale(${to.width / at.width}, ${to.height / at.height})` }], quick);
    } else gauge.animate([{ opacity: 1 }, { opacity: 0 }], { ...quick, duration: 300 });
    fill(0, 640, 'cubic-bezier(.5,0,.3,1)');
    await after(640);
    root.classList.remove('intro-dock');
    await after(140);
    done();
  }
  function done() {
    eyeZoom.disconnect();
    removeEventListener('resize', keepSize);
    root.classList.remove('intro-on', 'intro-dock');
    box.remove();
    mark('done');
    window.dispatchEvent(new Event('phosphor:shown'));
  }
  Promise.race([up.then(settled), after(LIMIT)])
    .catch(() => {})
    .then(() => after(document.hidden ? 0 : Math.max(0, LEAST - (performance.now() - born))))
    .then(reveal)
    .catch(done);
  window.PhosphorIntro = { times };
})();
