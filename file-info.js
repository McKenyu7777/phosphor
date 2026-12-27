'use strict';
// What an audio file on disk says about itself: title, artist, album, length and the YouTube video it was saved from.
// Phosphor, yt-dlp and WaveGrab all write the video's address into the file. Only the start of the file is read.
const fs = require('fs');

// the address in a tag made for it first: a description can link to other videos
const LINK = 'https?:\\/\\/(?:www\\.|music\\.)?(?:youtube\\.com\\/watch\\?v=|youtu\\.be\\/)([\\w-]{11})';
const TAGGED = new RegExp(`(?:purl|WOAS|WEBSITE|YouTube|COMM|comment)[\\s\\S]{0,16}?${LINK}`, 'i');
const ANY = new RegExp(LINK, 'i');
function youtubeIdOf(head) {
  const s = head.toString('latin1');
  const m = TAGGED.exec(s) || ANY.exec(s);
  return m ? m[1] : '';
}

const syncsafe = (b, at) => (b[at] << 21) | (b[at + 1] << 14) | (b[at + 2] << 7) | b[at + 3];
function text(b) {
  if (!b.length) return '';
  let s;
  if (b[0] === 0) s = b.toString('latin1', 1);
  else if (b[0] === 3) s = b.toString('utf8', 1);
  else {
    let body = Buffer.from(b.subarray(1, 1 + ((b.length - 1) & ~1)));
    const big = b[0] === 2 || (body[0] === 0xfe && body[1] === 0xff);
    if (big) body = body.swap16();
    s = body.toString('utf16le').replace(/^\uFEFF/, '');
  }
  return s.split('\0')[0].trim();
}
function id3(b) {
  if (b.length < 10 || b.toString('latin1', 0, 3) !== 'ID3') return { size: 0 };
  const v = b[3];
  const out = { size: 10 + syncsafe(b, 6) };
  const names = { TIT2: 'title', TPE1: 'artist', TALB: 'album' };
  for (let at = 10; at + 10 < Math.min(out.size, b.length) && v >= 3;) {
    const id = b.toString('latin1', at, at + 4);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const size = v === 4 ? syncsafe(b, at + 4) : b.readUInt32BE(at + 4);
    if (names[id] && at + 10 + size <= b.length) out[names[id]] = text(b.subarray(at + 10, at + 10 + size));
    at += 10 + size;
  }
  return out;
}
// seconds, from the frame count the encoder leaves in the first MPEG frame (0: not there)
function mpegSeconds(b) {
  if (b.length < 200 || b[0] !== 0xff || (b[1] & 0xe0) !== 0xe0) return 0;
  const version = (b[1] >> 3) & 3; // 3: MPEG-1, 2: MPEG-2, 0: MPEG-2.5
  const rate = [44100, 48000, 32000][(b[2] >> 2) & 3];
  if (!rate || version === 1) return 0;
  const mono = (b[3] >> 6) === 3;
  const at = 4 + (version === 3 ? (mono ? 17 : 32) : (mono ? 9 : 17));
  const tag = b.toString('latin1', at, at + 4);
  if ((tag !== 'Xing' && tag !== 'Info') || !(b.readUInt32BE(at + 4) & 1)) return 0;
  return Math.round(b.readUInt32BE(at + 8) * (version === 3 ? 1152 : 576) / (version === 3 ? rate : version === 2 ? rate / 2 : rate / 4));
}

const HEAD = 128 * 1024;
async function readFileInfo(file) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const at = async (from, n) => { const b = Buffer.alloc(n); const { bytesRead } = await fh.read(b, 0, n, from); return b.subarray(0, bytesRead); };
    let head = await at(0, HEAD);
    const tag = id3(head);
    let id = youtubeIdOf(head);
    // a big cover can stand before the address, and M4A keeps its tags at the end
    if (!id && tag.size > HEAD) id = youtubeIdOf(await at(HEAD - 64, Math.min(tag.size - HEAD + 64, 8 * 1024 * 1024)));
    if (!id && !tag.size) { const { size } = await fh.stat(); if (size > HEAD) id = youtubeIdOf(await at(Math.max(HEAD, size - 1024 * 1024), 1024 * 1024)); }
    return { title: tag.title || '', artist: tag.artist || '', album: tag.album || '', id, duration: tag.size ? mpegSeconds(await at(tag.size, 256)) : 0 };
  } finally { await fh.close(); }
}

module.exports = { readFileInfo, youtubeIdOf };
