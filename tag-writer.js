// Writes a song's info, lyrics and cover into the file itself: MP3, FLAC, Opus/Ogg, M4A, WAV and raw AAC. Works on
// bytes only (no ffmpeg), so the computer and the phone make the same files. The phone's WebM songs (Opus) are
// repacked as Ogg on the way, without touching the sound: music apps don't read tags from WebM.
// writeTags(bytes, ext, tags) -> { bytes, ext }. Throws on a file it doesn't understand; the caller keeps the original.
//
// tags: { title, artist, album, albumArtist, date 'YYYY[-MM-DD]', genre, trackNo, trackTotal, discNo, discTotal, isrc,
//         label, bpm, url, lyrics, cover: { mime, data } }
const utf8 = (s) => new TextEncoder().encode(String(s));
const ascii = (b, at, n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(b[at + i]); return s; };
const latin = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
const join = (parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const u32 = (n) => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const u32le = (n) => Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24);
const rd32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const rd32le = (b, at) => ((b[at + 3] << 24) | (b[at + 2] << 16) | (b[at + 1] << 8) | b[at]) >>> 0;
const bad = (why) => new Error(`tags: ${why}`);
const has = (v) => v !== undefined && v !== null && v !== '' && v !== 0;
const ofTotal = (n, total) => (has(total) ? `${n}/${total}` : String(n));

// ---------- pictures ----------
// width and height, which the FLAC/Ogg picture block carries (0 = unknown, which is allowed)
function imageSize(b) {
  if (b[0] === 0x89 && b.length > 24) return { width: rd32(b, 16), height: rd32(b, 20), depth: 24 };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let at = 2;
    while (at + 9 < b.length && b[at] === 0xff) {
      const m = b[at + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: (b[at + 5] << 8) | b[at + 6], width: (b[at + 7] << 8) | b[at + 8], depth: 24 };
      at += 2 + ((b[at + 2] << 8) | b[at + 3]);
    }
  }
  return { width: 0, height: 0, depth: 0 };
}
function pictureBlock(cover) {
  const { width, height, depth } = imageSize(cover.data);
  const mime = latin(cover.mime);
  return join([u32(3), u32(mime.length), mime, u32(0), u32(width), u32(height), u32(depth), u32(0), u32(cover.data.length), cover.data]);
}

// ---------- ID3v2.3 (MP3, AAC, WAV): the version every player and Windows itself reads ----------
function id3(tags) {
  const utf16 = (s) => { const o = new Uint8Array(2 + s.length * 2); o[0] = 0xff; o[1] = 0xfe; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); o[2 + i * 2] = c & 255; o[3 + i * 2] = c >> 8; } return o; };
  const frames = [];
  const frame = (id, ...body) => { const b = join(body); frames.push(latin(id), u32(b.length), Uint8Array.of(0, 0), b); };
  const enc = Uint8Array.of(1), end16 = Uint8Array.of(0, 0);
  const text = (id, v) => { if (has(v)) frame(id, enc, utf16(String(v))); };
  text('TIT2', tags.title); text('TPE1', tags.artist); text('TALB', tags.album); text('TPE2', tags.albumArtist);
  if (has(tags.date)) {
    text('TYER', String(tags.date).slice(0, 4));
    const d = /^\d{4}-(\d\d)-(\d\d)/.exec(tags.date);
    if (d) text('TDAT', d[2] + d[1]);
  }
  text('TCON', tags.genre);
  if (has(tags.trackNo)) text('TRCK', ofTotal(tags.trackNo, tags.trackTotal));
  if (has(tags.discNo)) text('TPOS', ofTotal(tags.discNo, tags.discTotal));
  text('TSRC', tags.isrc); text('TPUB', tags.label);
  if (has(tags.bpm)) text('TBPM', Math.round(tags.bpm));
  if (has(tags.url)) frame('WOAS', latin(tags.url));
  if (has(tags.lyrics)) frame('USLT', enc, latin('eng'), utf16(''), end16, utf16(tags.lyrics));
  if (tags.cover) frame('APIC', Uint8Array.of(0), latin(tags.cover.mime), Uint8Array.of(0, 3, 0), tags.cover.data);
  const body = join(frames.concat(new Uint8Array(1024)));
  const n = body.length;
  return join([latin('ID3'), Uint8Array.of(3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127), body]);
}
function skipId3(b) {
  let at = 0;
  while (b.length > at + 10 && ascii(b, at, 3) === 'ID3') at += 10 + ((b[at + 6] << 21) | (b[at + 7] << 14) | (b[at + 8] << 7) | b[at + 9]) + (b[at + 5] & 16 ? 10 : 0);
  return at;
}
function tagMpeg(b, tags) {
  const audio = b.subarray(skipId3(b));
  if (!(audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0)) throw bad('no MPEG or AAC frame where the sound should start');
  return join([id3(tags), audio]);
}

function tagWav(b, tags) {
  if (ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WAVE') throw bad('not a WAV file');
  const parts = [];
  let data = false;
  for (let at = 12; at + 8 <= b.length;) {
    const id = ascii(b, at, 4);
    // a WAV written to a pipe says "size unknown": the rest of the file
    const size = Math.min(rd32le(b, at + 4), b.length - at - 8);
    if (id === 'data') data = true;
    if (id !== 'id3 ' && id !== 'ID3 ' && id !== 'LIST') parts.push(latin(id), u32le(size), b.subarray(at + 8, at + 8 + size), new Uint8Array(size & 1));
    at += 8 + size + (size & 1);
  }
  if (!data) throw bad('WAV without sound');
  const tag = id3(tags);
  parts.push(latin('id3 '), u32le(tag.length), tag, new Uint8Array(tag.length & 1));
  const body = join(parts);
  return join([latin('RIFF'), u32le(body.length + 4), latin('WAVE'), body]);
}

// ---------- Vorbis comments (FLAC, Opus, Ogg) ----------
function comments(tags, withPicture) {
  const list = [];
  const add = (k, v) => { if (has(v)) list.push(utf8(`${k}=${v}`)); };
  add('TITLE', tags.title); add('ARTIST', tags.artist); add('ALBUM', tags.album); add('ALBUMARTIST', tags.albumArtist);
  add('DATE', tags.date); add('GENRE', tags.genre); add('TRACKNUMBER', tags.trackNo); add('TRACKTOTAL', tags.trackTotal);
  add('DISCNUMBER', tags.discNo); add('DISCTOTAL', tags.discTotal); add('ISRC', tags.isrc); add('ORGANIZATION', tags.label);
  if (has(tags.bpm)) add('BPM', Math.round(tags.bpm));
  add('WEBSITE', tags.url); add('LYRICS', tags.lyrics);
  if (withPicture && tags.cover) add('METADATA_BLOCK_PICTURE', Buffer.from(pictureBlock(tags.cover)).toString('base64'));
  const vendor = utf8('Phosphor');
  return join([u32le(vendor.length), vendor, u32le(list.length), ...list.flatMap((c) => [u32le(c.length), c])]);
}

function tagFlac(b0, tags) {
  const b = b0.subarray(skipId3(b0));
  if (ascii(b, 0, 4) !== 'fLaC') throw bad('not a FLAC file');
  const blocks = [];
  let at = 4;
  for (let last = false; !last;) {
    if (at + 4 > b.length) throw bad('cut-off FLAC file');
    last = !!(b[at] & 128);
    const type = b[at] & 127;
    const size = (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3];
    if (type !== 1 && type !== 4 && type !== 6) blocks.push([type, b.subarray(at + 4, at + 4 + size)]);
    at += 4 + size;
  }
  if (!blocks.length || blocks[0][0] !== 0) throw bad('FLAC without stream info');
  blocks.push([4, comments(tags, false)]);
  if (tags.cover) blocks.push([6, pictureBlock(tags.cover)]);
  blocks.push([1, new Uint8Array(1024)]);
  const out = [latin('fLaC')];
  blocks.forEach(([type, data], i) => {
    if (data.length > 0xffffff) throw bad('picture too big for FLAC');
    out.push(Uint8Array.of(type | (i === blocks.length - 1 ? 128 : 0), data.length >> 16, (data.length >> 8) & 255, data.length & 255), data);
  });
  return join([...out, b.subarray(at)]);
}

// ---------- Ogg ----------
const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let r = i << 24; for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; t[i] = r >>> 0; } return t; })();
function seal(page) { // checksum of a page, computed with its own field zeroed
  page[22] = page[23] = page[24] = page[25] = 0;
  let c = 0;
  for (let i = 0; i < page.length; i++) c = ((c << 8) ^ CRC[((c >>> 24) ^ page[i]) & 255]) >>> 0;
  page.set(u32le(c), 22);
  return page;
}
function oggPage({ flags, granule, serial, seq, lacing, body }) {
  const head = new Uint8Array(27 + lacing.length);
  head.set(latin('OggS'));
  head[5] = flags;
  const none = granule < 0;
  head.set(u32le(none ? 0xffffffff : granule >>> 0), 6);
  head.set(u32le(none ? 0xffffffff : Math.floor(granule / 4294967296)), 10);
  head.set(u32le(serial), 14);
  head.set(u32le(seq), 18);
  head[26] = lacing.length;
  head.set(lacing, 27);
  return seal(join([head, body]));
}
// packets -> pages. The last packet always ends its page. granules[i]: position after packet i.
function oggPages(packets, { serial, seq, granules, first = 0, last = 0 }) {
  const pages = [];
  let lacing = [], body = [], granule = -1, carried = false;
  const flush = (more) => {
    pages.push(oggPage({ flags: (carried ? 1 : 0) | (pages.length ? 0 : first), granule, serial, seq: seq++, lacing, body: join(body) }));
    lacing = []; body = []; granule = -1; carried = more;
  };
  packets.forEach((p, i) => {
    for (let at = 0; ; at += 255) {
      const n = Math.min(255, p.length - at);
      if (lacing.length === 255) flush(at > 0);
      lacing.push(n);
      body.push(p.subarray(at, at + n));
      if (n < 255) break;
    }
    granule = granules ? granules[i] : 0;
    // about a second per page, so seeking stays exact
    if (lacing.length >= 200 || (granules && i % 50 === 49)) flush(false);
  });
  if (lacing.length) flush(false);
  if (last && pages.length) { const p = pages[pages.length - 1]; p[5] |= last; seal(p); }
  return { pages, seq };
}
function commentPacket(kind, tags) {
  return kind === 'opus' ? join([latin('OpusTags'), comments(tags, true)]) : join([Uint8Array.of(3), latin('vorbis'), comments(tags, true), Uint8Array.of(1)]);
}
function tagOgg(b, tags) {
  const pages = [];
  for (let at = 0; at < b.length;) {
    if (at + 27 > b.length || ascii(b, at, 4) !== 'OggS') throw bad('broken Ogg page');
    const n = b[at + 26];
    let size = 0;
    for (let i = 0; i < n; i++) size += b[at + 27 + i];
    const end = at + 27 + n + size;
    if (end > b.length) throw bad('cut-off Ogg file');
    pages.push({ at, n, end });
    at = end;
  }
  if (!pages.length) throw bad('empty Ogg file');
  const serial = rd32le(b, 14);
  if (pages.some((p) => rd32le(b, p.at + 14) !== serial)) throw bad('Ogg with several streams');
  const packets = [];
  let part = [];
  let used = 0;
  let need = 0;
  let kind = '';
  while (used < pages.length && (!need || packets.length < need)) {
    const p = pages[used++];
    let at = p.at + 27 + p.n;
    for (let i = 0; i < p.n; i++) {
      const n = b[p.at + 27 + i];
      part.push(b.subarray(at, at + n));
      at += n;
      if (n < 255) { packets.push(join(part)); part = []; }
    }
    if (!kind && packets.length) {
      kind = ascii(packets[0], 0, 8) === 'OpusHead' ? 'opus' : ascii(packets[0], 1, 6) === 'vorbis' ? 'vorbis' : '';
      if (!kind) throw bad('Ogg that is neither Opus nor Vorbis');
      need = kind === 'opus' ? 2 : 3;
    }
  }
  if (packets.length !== need || part.length) throw bad('unusual Ogg headers');
  const start = oggPages([packets[0]], { serial, seq: 0, first: 2 });
  const rest = oggPages([commentPacket(kind, tags), ...packets.slice(2)], { serial, seq: start.seq });
  let seq = rest.seq;
  const audio = pages.slice(used).map((p) => { const page = b.slice(p.at, p.end); page.set(u32le(seq++), 18); return seal(page); });
  return join([...start.pages, ...rest.pages, ...audio]);
}

// ---------- WebM with Opus (YouTube's own file) -> Ogg Opus ----------
function opusSamples(p) { // length of an Opus packet at 48 kHz, from its first byte (RFC 6716)
  if (!p.length) return 0;
  const c = p[0] >> 3;
  const one = c < 12 ? [480, 960, 1920, 2880][c & 3] : c < 16 ? [480, 960][c & 1] : [120, 240, 480, 960][c & 3];
  const code = p[0] & 3;
  return one * (code === 0 ? 1 : code < 3 ? 2 : (p[1] || 0) & 63);
}
function webmToOgg(b, tags) {
  const id = (at) => { const f = b[at]; const n = f & 128 ? 1 : f & 64 ? 2 : f & 32 ? 3 : 4; let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[at + i]; return [v, at + n]; };
  const len = (at) => {
    let n = 1;
    while (n <= 8 && !(b[at] & (256 >> n))) n++;
    if (n > 8) throw bad('broken WebM file');
    let v = b[at] & ((256 >> n) - 1);
    let unknown = v === (256 >> n) - 1;
    for (let i = 1; i < n; i++) { v = v * 256 + b[at + i]; unknown = unknown && b[at + i] === 255; }
    return [unknown ? -1 : v, at + n];
  };
  const SEGMENT = 0x18538067, CLUSTER = 0x1f43b675, TRACKS = 0x1654ae6b, ENTRY = 0xae, GROUP = 0xa0, SIMPLE = 0xa3, BLOCK = 0xa1;
  const TOP = new Set([CLUSTER, TRACKS, 0x1549a966, 0x114d9b74, 0x1c53bb6b, 0x1254c367, 0x1043a770, 0x1941a469]);
  if (id(0)[0] !== 0x1a45dfa3) throw bad('not a WebM file');
  let head = null, track = -1, cur = null;
  const packets = [];
  const block = (at, end) => {
    const [no, p] = len(at);
    if (track !== -1 && no !== track) return;
    if (b[p + 2] & 6) throw bad('WebM with laced blocks');
    packets.push(b.subarray(p + 3, end));
  };
  (function walk(at, end, inCluster) {
    while (at < end) {
      const [el, a] = id(at);
      if (inCluster && TOP.has(el)) return at; // an open-ended cluster stops where the next part starts
      let [size, body] = len(a);
      const stop = size < 0 ? end : body + size;
      if (stop > end) throw bad('cut-off WebM file');
      let next = stop;
      if (el === SEGMENT || el === TRACKS || el === GROUP) walk(body, stop, false);
      else if (el === CLUSTER) next = walk(body, stop, size < 0) || stop;
      else if (el === ENTRY) { cur = {}; walk(body, stop, false); if (cur.codec === 'A_OPUS' && !head) { head = cur.priv; track = cur.no; } cur = null; }
      else if (el === SIMPLE || el === BLOCK) block(body, stop);
      else if (cur && el === 0xd7) cur.no = b[stop - 1];
      else if (cur && el === 0x86) cur.codec = ascii(b, body, size).replace(/\0+$/, '');
      else if (cur && el === 0x63a2) cur.priv = b.subarray(body, stop);
      at = next;
    }
    return 0;
  })(0, b.length, false);
  if (!head || ascii(head, 0, 8) !== 'OpusHead' || !packets.length) throw bad('WebM without Opus sound');
  let g = 0;
  const granules = packets.map((p) => (g += opusSamples(p)));
  const serial = 0x50484f53;
  const a = oggPages([head], { serial, seq: 0, first: 2 });
  const c = oggPages([commentPacket('opus', tags)], { serial, seq: a.seq });
  const s = oggPages(packets, { serial, seq: c.seq, granules, last: 4 });
  return join([...a.pages, ...c.pages, ...s.pages]);
}

// ---------- MP4 (M4A) ----------
function atoms(b, from, to) {
  const out = [];
  for (let at = from; at + 8 <= to;) {
    let size = rd32(b, at), head = 8;
    if (size === 1) { size = rd32(b, at + 8) * 4294967296 + rd32(b, at + 12); head = 16; } else if (size === 0) size = to - at;
    if (size < head || at + size > to) throw bad('broken MP4 file');
    out.push({ type: ascii(b, at + 4, 4), at, head, end: at + size });
    at += size;
  }
  return out;
}
const atom = (type, ...body) => { const d = join(body); return join([u32(d.length + 8), latin(type), d]); };
function ilst(tags) {
  const data = (kind, d) => atom('data', u32(kind), u32(0), d);
  const items = [];
  const text = (k, v) => { if (has(v)) items.push(atom(k, data(1, utf8(v)))); };
  text('\u00a9nam', tags.title); text('\u00a9ART', tags.artist); text('\u00a9alb', tags.album); text('aART', tags.albumArtist);
  text('\u00a9day', tags.date); text('\u00a9gen', tags.genre);
  const pair = (n, total) => Uint8Array.of(0, 0, n >> 8, n & 255, (total || 0) >> 8, (total || 0) & 255);
  if (has(tags.trackNo)) items.push(atom('trkn', data(0, join([pair(tags.trackNo, tags.trackTotal), Uint8Array.of(0, 0)]))));
  if (has(tags.discNo)) items.push(atom('disk', data(0, pair(tags.discNo, tags.discTotal))));
  if (has(tags.bpm)) { const n = Math.round(tags.bpm); items.push(atom('tmpo', data(21, Uint8Array.of(n >> 8, n & 255)))); }
  text('\u00a9lyr', tags.lyrics);
  const free = (name, v) => { if (has(v)) items.push(atom('----', atom('mean', u32(0), latin('com.apple.iTunes')), atom('name', u32(0), latin(name)), data(1, utf8(v)))); };
  free('ISRC', tags.isrc); free('LABEL', tags.label); free('WEBSITE', tags.url);
  if (tags.cover) items.push(atom('covr', data(tags.cover.mime === 'image/png' ? 14 : 13, tags.cover.data)));
  return atom('ilst', ...items);
}
function tagMp4(b, tags) {
  const top = atoms(b, 0, b.length);
  if (!top.length || top[0].type !== 'ftyp') throw bad('not an MP4 file');
  const moov = top.find((a) => a.type === 'moov');
  if (!moov) throw bad('MP4 without an index');
  const hdlr = atom('hdlr', u32(0), u32(0), latin('mdirappl'), new Uint8Array(9));
  const udta = atom('udta', atom('meta', u32(0), hdlr, ilst(tags)));
  const kept = atoms(b, moov.at + moov.head, moov.end).filter((a) => a.type !== 'udta' && a.type !== 'meta').map((a) => b.slice(a.at, a.end));
  const fresh = atom('moov', ...kept, udta);
  // the index says where in the file the sound is: everything behind it moved by this much
  const shift = fresh.length - (moov.end - moov.at);
  const move32 = (at) => { const v = rd32(fresh, at); if (v >= moov.end) fresh.set(u32(v + shift), at); };
  const move64 = (d, at) => { const v = rd32(d, at) * 4294967296 + rd32(d, at + 4); if (v >= moov.end) { d.set(u32(Math.floor((v + shift) / 4294967296)), at); d.set(u32((v + shift) >>> 0), at + 4); } };
  (function fix(from, to) {
    for (const a of atoms(fresh, from, to)) {
      const body = a.at + a.head;
      if (['trak', 'mdia', 'minf', 'stbl'].includes(a.type)) fix(body, a.end);
      else if (a.type === 'stco') for (let i = 0, n = rd32(fresh, body + 4); i < n; i++) move32(body + 8 + i * 4);
      else if (a.type === 'co64') for (let i = 0, n = rd32(fresh, body + 4); i < n; i++) move64(fresh, body + 8 + i * 8);
    }
  })(8, fresh.length);
  const out = [];
  for (const a of top) {
    if (a === moov) out.push(fresh);
    else if (a.type === 'mfra') continue; // an optional seek table of absolute positions
    else if (a.type === 'moof') {
      const d = b.slice(a.at, a.end);
      for (const t of atoms(d, a.head, d.length)) if (t.type === 'traf') for (const h of atoms(d, t.at + t.head, t.end)) if (h.type === 'tfhd' && (d[h.at + h.head + 3] & 1)) move64(d, h.at + h.head + 8);
      out.push(d);
    } else out.push(b.subarray(a.at, a.end));
  }
  return join(out);
}

function writeTags(bytes, ext, tags) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 64) throw bad('empty file');
  const t = { ...tags };
  if (t.cover && !(t.cover.data && t.cover.data.length && /^image\/(jpeg|png)$/.test(t.cover.mime))) delete t.cover;
  // by what the file is, not by what it is called
  const start = ascii(b, 0, 4);
  if (start === 'OggS') return { bytes: tagOgg(b, t), ext: ext === '.ogg' || ext === '.oga' ? ext : '.opus' };
  if (start === 'fLaC') return { bytes: tagFlac(b, t), ext: '.flac' };
  if (start === 'RIFF') return { bytes: tagWav(b, t), ext: '.wav' };
  if (rd32(b, 0) === 0x1a45dfa3) return { bytes: webmToOgg(b, t), ext: '.ogg' };
  if (ascii(b, 4, 4) === 'ftyp') return { bytes: tagMp4(b, t), ext: '.m4a' };
  const at = skipId3(b);
  if (ascii(b, at, 4) === 'fLaC') return { bytes: tagFlac(b, t), ext: '.flac' };
  return { bytes: tagMpeg(b, t), ext: ext === '.aac' ? '.aac' : '.mp3' };
}

module.exports = { writeTags, imageSize, opusSamples };
