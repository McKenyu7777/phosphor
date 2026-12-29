// The digital dash: builds the cluster above the app, moves the player's own buttons into it (same elements, so
// everything app.js does with them still works) and draws the segments. The colour follows the accent setting.
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const mobile = document.documentElement.classList.contains('is-mobile');
  const $ = (id) => document.getElementById(id);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  // ---------- seven-segment digits (slanted, with the unlit segments showing) ----------
  const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '' };
  const W = 44, H = 80, T = 9, G = 1.6;
  const bar = (x, y) => [[x + G, y], [x + T / 2 + G, y - T / 2], [x + W - T / 2 - G, y - T / 2], [x + W - G, y], [x + W - T / 2 - G, y + T / 2], [x + T / 2 + G, y + T / 2]];
  const post = (x, y) => { const L = (H - T) / 2; return [[x, y + G], [x + T / 2, y + T / 2 + G], [x + T / 2, y + L - T / 2 - G], [x, y + L - G], [x - T / 2, y + L - T / 2 - G], [x - T / 2, y + T / 2 + G]]; };
  const mid = (H) / 2, top = T / 2, low = H - T / 2;
  const SHAPES = { a: bar(0, top), g: bar(0, mid), d: bar(0, low), f: post(0, top), b: post(W, top), e: post(0, mid), c: post(W, mid) };
  function digits(pattern) { // '8:88' -> a display that shows strings of that shape
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'vfd-digits');
    svg.setAttribute('aria-hidden', 'true');
    const cells = [];
    let x = T;
    for (const ch of pattern) {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('transform', `translate(${x + 8} 0) skewX(-7)`);
      const parts = {};
      if (ch === ':') {
        [mid - 15, mid + 15].forEach((y) => { const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', 0); c.setAttribute('cy', y); c.setAttribute('r', 5); g.append(c); (parts.dots || (parts.dots = [])).push(c); });
        x += 20;
      } else {
        for (const k of 'abcdefg') { const p = document.createElementNS(NS, 'polygon'); p.setAttribute('points', SHAPES[k].map((q) => q.join(',')).join(' ')); g.append(p); parts[k] = p; }
        x += W + 21;
      }
      cells.push({ ch, parts });
      svg.append(g);
    }
    svg.setAttribute('viewBox', `0 0 ${x + 2} ${H}`);
    let shown = null;
    return { el: svg, set(text) {
      if (text === shown) return;
      shown = text;
      const s = text.padStart(cells.length, ' ').slice(-cells.length);
      cells.forEach((c, i) => {
        if (c.parts.dots) c.parts.dots.forEach((d) => d.classList.toggle('on', s[i] === ':'));
        else for (const k of 'abcdefg') c.parts[k].classList.toggle('on', (SEG[s[i]] || '').includes(k));
      });
      svg.classList.toggle('lit', !!text.trim());
    } };
  }

  // ---------- colour ----------
  let ink = '#2ff0cf', dim = '#08201d';
  function lampColor() {
    const C = window.PhosphorCore;
    let hex = C ? C.state.themeAccent : '';
    if (C && C.state.themeMode === 'auto') hex = document.documentElement.style.getPropertyValue('--md-sys-color-primary').trim() || hex;
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return '#2ff0cf';
    const n = parseInt(m[1], 16);
    const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d < 0.06 || document.body.classList.contains('intensity-zero')) return '#e9f3f1'; // white lamps
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    // phosphor is never pastel or murky; blues and reds need more light to read on black
    const l = h > 215 && h < 290 ? 70 : h > 335 || h < 20 ? 63 : 58;
    return `hsl(${Math.round(h)} 88% ${l}%)`;
  }
  function recolor() {
    const next = lampColor();
    if (next === ink) return;
    ink = next;
    try { localStorage.setItem('phosphor_dl_intro_ink', ink); } catch (e) {} // the intro starts in this colour next time
    const s = document.documentElement.style;
    s.setProperty('--vfd', ink);
    s.setProperty('--vfd-solid', ink);
    dim = getComputedStyle(document.documentElement).getPropertyValue('--unlit').trim() || dim;
    ghost = null;
    dirty = true;
  }

  // ---------- canvases ----------
  let ghost = null, dirty = true, tach, seek, vol;
  function fit(c) {
    const r = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(c.clientWidth * r), h = Math.round(c.clientHeight * r);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; if (c === tach) ghost = null; dirty = true; }
    return { ctx: c.getContext('2d'), w, h, r };
  }
  const RED = '#ff4a2e';
  const redFrom = 0.84;
  const unlit = (red) => (red ? 'rgba(255,74,46,.13)' : ghostInk());
  let ghostColor = '', ghostFor = '';
  function ghostInk() {
    if (ghostFor !== ink) { ghostFor = ink; ghostColor = ink.startsWith('hsl') ? ink.replace(')', ' / .12)') : 'rgba(233,243,241,.12)'; if (ink === '#2ff0cf') ghostColor = 'rgba(47,240,207,.12)'; }
    return ghostColor;
  }
  // The sweep: columns of slanted segments whose height climbs to the right, like the car's tachometer.
  // Computer: each column is a band of the music. Phone (no spectrum there): it fills with the song's position.
  function shape(w, h, r) {
    const pitch = (mobile ? 9 : 11) * r, foot = 15 * r, seg = (mobile ? 5 : 5.5) * r, gap = 2 * r;
    const n = Math.max(8, Math.floor((w - 12 * r) / pitch));
    const cols = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const top = (h - foot) * (0.26 + 0.74 * Math.pow(t, 0.62));
      cols.push({ x: i * pitch, t, segs: Math.max(2, Math.floor(top / (seg + gap))) });
    }
    return { pitch, foot, seg, gap, cols, bw: pitch - 3 * r };
  }
  let geo = null, geoKey = '';
  function block(ctx, g, c, j, h, r) {
    const y = h - g.foot - (j + 1) * (g.seg + g.gap) + g.gap;
    const s = 2 * r;
    const x = c.x + (j * (g.seg + g.gap)) * 0.12;
    ctx.moveTo(x + s, y); ctx.lineTo(x + g.bw + s, y); ctx.lineTo(x + g.bw, y + g.seg); ctx.lineTo(x, y + g.seg); ctx.closePath();
  }
  const clock = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
  let levels = null, bins = null;
  function drawTach(pos, dur, playing) {
    const { ctx, w, h, r } = fit(tach);
    if (!w || !h) return;
    const key = `${w}x${h}`;
    if (geoKey !== key) { geo = shape(w, h, r); geoKey = key; levels = new Float32Array(geo.cols.length); ghost = null; }
    const g = geo;
    const label = mobile ? `${Math.round(dur || 0)}` : 'hz';
    if (!ghost || ghost.label !== label || ghost.ink !== ink) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d');
      for (const red of [false, true]) {
        x.beginPath();
        g.cols.forEach((col) => { if ((col.t >= redFrom) === red) for (let j = 0; j < col.segs; j++) block(x, g, col, j, h, r); });
        x.fillStyle = unlit(red);
        x.fill();
      }
      x.font = `600 ${11 * r}px "Barlow Condensed", sans-serif`;
      x.fillStyle = ink; x.globalAlpha = 0.72; x.textBaseline = 'alphabetic';
      const marks = mobile ? [0, 0.25, 0.5, 0.75, 1].map((t) => [t, dur ? clock(dur * t) : '-:--']) : [[0, '60 Hz'], [0.25, '250'], [0.5, '1k'], [0.75, '4k'], [1, '16k']];
      marks.forEach(([t, s]) => { x.textAlign = t === 0 ? 'left' : t === 1 ? 'right' : 'center'; x.fillText(s, t === 1 ? g.cols[g.cols.length - 1].x + g.bw : t * g.cols[g.cols.length - 1].x + (t ? g.bw / 2 : 0), h - 2 * r); });
      ghost = { c, label, ink };
    }
    const n = g.cols.length;
    if (mobile) {
      const f = dur ? pos / dur : 0;
      g.cols.forEach((col, i) => { levels[i] = dur && (i + 0.5) / n <= f ? 1 : 0; });
    } else {
      const A = window.PhosphorCore.analyser && window.PhosphorCore.analyser();
      if (A && playing) {
        if (!bins || bins.length !== A.frequencyBinCount) bins = new Uint8Array(A.frequencyBinCount);
        A.getByteFrequencyData(bins);
      }
      const rate = (A && A.context.sampleRate) || 48000;
      g.cols.forEach((col, i) => {
        let v = 0;
        if (A && playing) {
          const f = 60 * Math.pow(16000 / 60, col.t);
          const at = Math.min(bins.length - 1.001, (f / (rate / 2)) * bins.length);
          const k = Math.floor(at);
          v = (bins[k] + (bins[k + 1] - bins[k]) * (at - k)) / 255;
          v = Math.min(1, Math.pow(v, 1.35) * (1 + col.t * 0.5));
        }
        levels[i] = v > levels[i] ? levels[i] + (v - levels[i]) * 0.6 : Math.max(v, levels[i] - 0.05);
      });
    }
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(ghost.c, 0, 0);
    for (const red of [false, true]) {
      ctx.beginPath();
      g.cols.forEach((col, i) => { if ((col.t >= redFrom) === red) { const m = Math.round(levels[i] * col.segs); for (let j = 0; j < m; j++) block(ctx, g, col, j, h, r); } });
      ctx.fillStyle = red ? RED : ink;
      ctx.globalAlpha = 0.28; ctx.lineWidth = 4 * r; ctx.strokeStyle = ctx.fillStyle; ctx.stroke();
      ctx.globalAlpha = 1; ctx.fill();
    }
  }
  function drawRow(c, f, red) {
    const { ctx, w, h, r } = fit(c);
    if (!w || !h) return;
    const p = 9 * r, n = Math.floor(w / p), k = 3 * r;
    ctx.clearRect(0, 0, w, h);
    const lit = Math.round(f * n);
    for (const [from, to, a] of [[0, n, 0], [0, lit, 1]]) {
      for (const hot of [false, true]) {
        ctx.beginPath();
        for (let i = from; i < to; i++) { if (!!(red && i / n >= red) !== hot) continue; const x = i * p; ctx.moveTo(x + k, 1); ctx.lineTo(x + p - 2.5 * r + k, 1); ctx.lineTo(x + p - 2.5 * r, h - 1); ctx.lineTo(x, h - 1); ctx.closePath(); }
        ctx.fillStyle = a ? (hot ? RED : ink) : unlit(hot);
        ctx.fill();
      }
    }
  }

  // ---------- build ----------
  function build() {
    const C = window.PhosphorCore;
    const bar = $('playbar'), head = $('titlebar');
    if (!C || !bar || !head || $('vfd-dash')) return;
    const make = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
    const dash = make(`<section id="vfd-dash" aria-label="Player">
      <div class="dash-glass">
        <button type="button" class="dash-art" id="dash-art" title="Now playing and lyrics" aria-label="Now playing and lyrics"><img id="dash-art-img" alt="" draggable="false" hidden></button>
        <div class="dash-time"><span class="dash-cap" data-i18n>Elapsed</span></div>
        <div class="dash-tach"><canvas id="vfd-tach" aria-hidden="true"></canvas></div>
        <div class="dash-vol"><div class="dash-vol-head"><span class="dash-cap" data-i18n>Volume</span></div><div class="dash-gauge"><canvas id="vfd-vol" aria-hidden="true"></canvas></div></div>
        <div class="dash-song"><span class="dash-end" id="vfd-end"></span>
          <div class="dash-seek" id="vfd-seek-wrap"><canvas id="vfd-seek" aria-hidden="true"></canvas></div></div>
      </div>
      <div class="dash-keys"><div class="keys-more keys-a"></div><div class="keys-drive"></div><div class="keys-more keys-b"></div></div>
    </section>`);
    head.after(dash);
    if ($('mini-lyrics-container')) dash.append($('mini-lyrics-container')); // shown in the mini window
    const time = digits('88:88'), vd = digits('888');
    dash.querySelector('.dash-time').append(time.el);
    dash.querySelector('.dash-vol-head').append(vd.el);
    const slider = $('volume-slider');
    slider.setAttribute('aria-label', 'Volume');
    dash.querySelector('.dash-gauge').append(slider);
    dash.querySelector('.dash-song').prepend(bar.querySelector('.track-meta'));
    tach = $('vfd-tach'); seek = $('vfd-seek'); vol = $('vfd-vol');

    const I = window.PhosphorI18n;
    const T = (s) => (I ? I.T(s) : s);
    const icon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const LINK = icon('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/>');
    const sync = make(`<button type="button" id="btn-dash-sync" data-open-dl-match title="Match downloads between your devices">${icon('<path d="M4 9h13l-3.5-3.5M20 15H7l3.5 3.5"/>')}</button>`);
    const add = make(`<button type="button" id="btn-dash-add" title="Add this song to a playlist">${icon('<path d="M4 6h12M4 11h12M4 16h7M18 14v7M14.5 17.5h7"/>')}</button>`);
    add.addEventListener('click', () => { if (C.state.currentTrack) C.addToPlaylistDialog(C.state.currentTrack); else C.toast(T('Play a song first'), 'info'); });
    const keys = {
      '.keys-a': [['btn-toggle-fav', 'Like'], [add, 'Add'], ['btn-playbar-more', 'Download'], [sync, 'Sync'], ['btn-playbar-share', 'Share'], ['btn-edit-current-track', 'Edit']],
      '.keys-drive': [['btn-shuffle', 'Shuffle'], ['btn-prev', 'Prev'], ['btn-play-pause', ''], ['btn-next', 'Next'], ['btn-repeat', 'Repeat'], ...(mobile ? [['btn-playbar-radio', 'Radio']] : [])],
      // a phone's second row only shows with the full player open, so Radio stands in the first one there
      '.keys-b': [...(mobile ? [] : [['btn-playbar-radio', 'Radio']]), ['btn-toggle-queue', 'Queue'], ['btn-toggle-lyrics-panel', 'Lyrics'], ['btn-open-settings', 'Audio'], ['btn-volume-mute', 'Mute']],
    };
    const caps = [];
    for (const [where, list] of Object.entries(keys)) {
      const box = dash.querySelector(where);
      for (const [ref, cap] of list) {
        const b = typeof ref === 'string' ? $(ref) : ref;
        if (!b) continue;
        box.append(b.id === 'btn-play-pause' ? b.parentElement : b);
        if (cap) caps.push([b, cap]);
      }
    }
    // the link box opens from next to the search
    const nav = document.querySelector('.top-nav');
    const key = make(`<button type="button" class="link-key" title="Paste YouTube or Spotify links" aria-label="Paste YouTube or Spotify links">${LINK}<span data-i18n>Paste links</span></button>`);
    key.addEventListener('click', () => window.PhosphorLinkBox.open());
    if (nav) nav.insertBefore(key, nav.querySelector('.platform-switch-container'));
    document.querySelectorAll('.sidebar .nav-item, .sidebar .rail-icon-btn').forEach((b) => caps.push([b, { 'nav-discover': 'Home', 'nav-local': 'Files', 'btn-toggle-presets-drawer': 'Presets', 'btn-toggle-playlists-drawer': 'Playlists', 'nav-settings': 'Settings', 'nav-history': 'History', 'nav-downloads': 'Downloads', 'nav-favorites': 'Liked', 'nav-albums': 'Albums', 'nav-artists': 'Artists' }[b.id] || b.title]));
    $('btn-playbar-more').insertAdjacentHTML('beforeend', '<span class="nav-badge" id="dash-downloads-count" hidden></span>');
    const caption = () => caps.forEach(([b, c]) => { b.dataset.cap = T(c); });
    caption();
    window.addEventListener('phosphor:i18n', caption);

    // the cover: what the player settled on, including its fallbacks for a dead picture
    const from = $('playbar-artwork'), art = $('dash-art-img');
    const showArt = () => {
      const src = from.style.display === 'none' || !C.state.currentTrack ? '' : from.getAttribute('src') || '';
      if (!src) { art.hidden = true; art.removeAttribute('src'); } else if (art.getAttribute('src') !== src) art.src = src;
    };
    art.addEventListener('load', () => { art.hidden = false; });
    art.addEventListener('error', () => { art.hidden = true; });
    new MutationObserver(showArt).observe(from, { attributes: true, attributeFilter: ['src', 'style'] });
    window.addEventListener('phosphor:track', () => setTimeout(showArt, 0));
    showArt();
    $('dash-art').addEventListener('click', () => $('btn-toggle-lyrics-panel').click());

    // ---------- seeking ----------
    const audio = C.audio;
    const length = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : (C.state.currentTrack && Number(C.state.currentTrack.duration)) || 0);
    const strip = mobile ? tach.parentElement : $('vfd-seek-wrap');
    let drag = null;
    strip.tabIndex = 0;
    strip.setAttribute('role', 'slider');
    strip.setAttribute('aria-label', T('Position'));
    const at = (e) => { const b = strip.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)); };
    strip.addEventListener('pointerdown', (e) => { if (e.button || !length()) return; drag = at(e); strip.setPointerCapture(e.pointerId); dirty = true; });
    strip.addEventListener('pointermove', (e) => { if (drag !== null) { drag = at(e); dirty = true; } });
    strip.addEventListener('pointerup', () => { if (drag !== null) { C.seek(drag * length()); drag = null; dirty = true; } });
    strip.addEventListener('pointercancel', () => { drag = null; dirty = true; });
    strip.addEventListener('keydown', (e) => {
      const by = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 30, PageDown: -30 }[e.key];
      if (!by) return;
      e.preventDefault(); e.stopPropagation();
      C.seek(Math.min(Math.max(0, audio.currentTime + by), Math.max(0, length() - 1)));
    });
    if (mobile) dash.querySelector('.dash-song').addEventListener('click', (e) => { if (!e.target.closest('button, a')) $('btn-toggle-lyrics-panel').click(); });

    // ---------- drawing ----------
    let last = 0, still = 0, raf = 0;
    function frame(now) {
      raf = 0;
      const playing = !audio.paused && !!C.state.currentTrack;
      const slow = mobile || calm.matches || document.body.classList.contains('perf');
      if (dirty || now - last >= (slow ? 240 : 33)) {
        last = now;
        dirty = false;
        const dur = length();
        const pos = drag !== null ? drag * dur : audio.currentTime || 0;
        time.set(C.state.currentTrack ? (pos >= 6000 ? '99:59' : clock(Math.min(pos, 5999)).replace(/^(\d+):(\d\d):(\d\d)$/, (m, h, a, b) => `${h * 60 + +a}:${b}`)) : '--:--');
        if (!mobile) {
          drawRow(seek, dur ? pos / dur : 0);
          const v = Number(slider.value);
          vd.set(String(Math.round((C.state.isMuted ? 0 : v) * 100)));
          drawRow(vol, C.state.isMuted ? 0 : v, 0.86);
          const e = dur ? clock(dur) : '';
          if ($('vfd-end').textContent !== e) $('vfd-end').textContent = e;
        }
        drawTach(pos, dur, playing && !calm.matches);
        strip.setAttribute('aria-valuemin', 0); strip.setAttribute('aria-valuemax', Math.round(dur)); strip.setAttribute('aria-valuenow', Math.round(pos)); strip.setAttribute('aria-valuetext', `${clock(pos)} / ${clock(dur)}`);
        still = playing ? 0 : still + 1;
      }
      if (!document.hidden && (playing || still < 24 || drag !== null)) raf = requestAnimationFrame(frame);
    }
    const wake = () => { still = 0; dirty = true; if (!raf && !document.hidden) raf = requestAnimationFrame(frame); };
    ['play', 'playing', 'pause', 'seeked', 'loadedmetadata', 'durationchange', 'emptied', 'volumechange'].forEach((n) => audio.addEventListener(n, wake));
    slider.addEventListener('input', wake);
    strip.addEventListener('pointerdown', wake);
    window.addEventListener('phosphor:track', wake);
    window.addEventListener('phosphor:queue', wake);
    document.addEventListener('visibilitychange', wake);
    dash.addEventListener('click', () => setTimeout(wake, 0));
    new ResizeObserver(() => { document.documentElement.style.setProperty('--dash-h', `${Math.ceil(dash.offsetHeight)}px`); wake(); }).observe(dash);

    // lamps: what is switched on right now
    const lamp = (id, on) => { const b = $(id); if (b && b.classList.contains('lamp') !== !!on) b.classList.toggle('lamp', !!on); };
    const lamps = () => {
      const q = C.state.queue || [];
      const cur = C.state.currentTrack;
      lamp('btn-shuffle', C.state.isShuffle);
      lamp('btn-repeat', C.state.repeatMode !== 'off');
      lamp('btn-toggle-fav', cur && C.isFavorite(cur));
      lamp('btn-playbar-radio', C.radioOn && C.radioOn());
      lamp('btn-toggle-lyrics-panel', !$('right-panel').classList.contains('hidden') && $('drawer-queue').classList.contains('hidden'));
      lamp('btn-toggle-queue', !$('right-panel').classList.contains('hidden') && !$('drawer-queue').classList.contains('hidden'));
      lamp('btn-volume-mute', C.state.isMuted);
      lamp('btn-playbar-more', document.body.classList.contains('downloads-on'));
      lamp('btn-dash-sync', document.body.classList.contains('peer-on'));
      return q;
    };
    lamps();
    setInterval(() => { if (!document.hidden) lamps(); }, 700);
    dash.addEventListener('click', () => setTimeout(lamps, 60));
    window.addEventListener('phosphor:track', lamps);

    recolor();
    new MutationObserver(() => { recolor(); if (dirty) wake(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    if (document.fonts) document.fonts.ready.then(() => { ghost = null; wake(); });
    wake();
  }
  if (window.PhosphorCore) build(); else window.addEventListener('phosphor:ready', build, { once: true });
})();
