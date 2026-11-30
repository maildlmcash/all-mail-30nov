// Removes metadata from uploaded images before they are stored and published.
// Phone photos carry GPS location, camera serial numbers and editing history; none of that
// belongs on a public website. Only what changes how the image looks is kept: colour profiles,
// transparency, animation, and the EXIF orientation (rewritten as a minimal EXIF block).
import { fail } from '../core.ts';

const damaged = (): never => fail(415, 'This image file looks damaged. Open it, save it again, then upload it.');

// ---------- EXIF orientation (TIFF structure)

/** Reads the Orientation tag (0x0112) from a TIFF structure, or 0 when there is none. */
export function tiffOrientation(t: Buffer): number {
  if (t.length < 8) return 0;
  const le = t.toString('ascii', 0, 2) === 'II';
  if (!le && t.toString('ascii', 0, 2) !== 'MM') return 0;
  const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const ifd = u32(4);
  if (ifd + 2 > t.length) return 0;
  const n = u16(ifd);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > t.length) return 0;
    if (u16(e) === 0x0112 && u16(e + 2) === 3) {
      const v = u16(e + 8);
      return v >= 1 && v <= 8 ? v : 0;
    }
  }
  return 0;
}

/** A TIFF structure holding only the Orientation tag. */
function tiffWithOrientation(o: number): Buffer {
  const t = Buffer.alloc(26);
  t.write('MM', 0, 'ascii');
  t.writeUInt16BE(42, 2);
  t.writeUInt32BE(8, 4); // IFD0 offset
  t.writeUInt16BE(1, 8); // one entry
  t.writeUInt16BE(0x0112, 10); // Orientation
  t.writeUInt16BE(3, 12); // SHORT
  t.writeUInt32BE(1, 14); // count
  t.writeUInt16BE(o, 18); // value (+2 bytes padding)
  t.writeUInt32BE(0, 22); // no next IFD
  return t;
}

// ---------- JPEG

/** Keeps APP0 (JFIF), ICC colour profiles (APP2) and Adobe colour info (APP14); drops every other APPn segment, comments and anything after the image ends. */
export function stripJpeg(b: Buffer): Buffer {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) damaged();
  const out: Buffer[] = [b.subarray(0, 2)];
  let orientation = 0;
  let wroteExif = false;
  let p = 2;
  let ended = false;
  while (p < b.length) {
    if (b[p] !== 0xff) damaged();
    while (p < b.length && b[p] === 0xff && b[p + 1] === 0xff) p++; // fill bytes
    if (p + 1 >= b.length) damaged();
    const m = b[p + 1];
    if (m === 0xd9) {
      out.push(b.subarray(p, p + 2));
      ended = true;
      break;
    }
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      out.push(b.subarray(p, p + 2));
      p += 2;
      continue;
    }
    if (p + 4 > b.length) damaged();
    const len = b.readUInt16BE(p + 2);
    if (len < 2 || p + 2 + len > b.length) damaged();
    const seg = b.subarray(p, p + 2 + len);
    const body = seg.subarray(4);
    let keep = true;
    if (m >= 0xe0 && m <= 0xef) {
      keep = m === 0xe0 || m === 0xee || (m === 0xe2 && body.toString('latin1', 0, 12) === 'ICC_PROFILE\0');
      if (m === 0xe1 && body.toString('latin1', 0, 6) === 'Exif\0\0') {
        orientation ||= tiffOrientation(body.subarray(6));
        // The minimal EXIF block goes where the original was.
        if (!wroteExif && orientation > 1) {
          const tiff = tiffWithOrientation(orientation);
          const app1 = Buffer.alloc(4 + 6 + tiff.length);
          app1[0] = 0xff;
          app1[1] = 0xe1;
          app1.writeUInt16BE(2 + 6 + tiff.length, 2);
          app1.write('Exif\0\0', 4, 'latin1');
          tiff.copy(app1, 10);
          out.push(app1);
          wroteExif = true;
        }
      }
    } else if (m === 0xfe) keep = false; // comment
    if (keep) out.push(seg);
    p += 2 + len;
    if (m === 0xda) {
      // Entropy-coded data runs until the next real marker (0xFF followed by something other than 0x00, a restart marker or fill).
      const start = p;
      while (p < b.length) {
        if (b[p] === 0xff && p + 1 < b.length) {
          const n = b[p + 1];
          if (n === 0x00 || (n >= 0xd0 && n <= 0xd7) || n === 0xff) {
            p += n === 0xff ? 1 : 2;
            continue;
          }
          break;
        }
        p++;
      }
      out.push(b.subarray(start, p));
    }
  }
  // A file cut short still shows what it has; finish it properly.
  if (!ended) out.push(Buffer.from([0xff, 0xd9]));
  return Buffer.concat(out);
}

// ---------- PNG

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer): Buffer {
  const c = Buffer.alloc(12 + data.length);
  c.writeUInt32BE(data.length, 0);
  c.write(type, 4, 'latin1');
  data.copy(c, 8);
  c.writeUInt32BE(crc32(c.subarray(4, 8 + data.length)), 8 + data.length);
  return c;
}

/** Ancillary chunks that change how the image is shown (colour, transparency, size, animation). Everything else ancillary is dropped. */
const PNG_KEEP = new Set(['tRNS', 'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'mDCV', 'mDCv', 'cLLI', 'cLLi', 'bKGD', 'pHYs', 'sPLT', 'hIST', 'acTL', 'fcTL', 'fdAT']);

export function stripPng(b: Buffer): Buffer {
  if (b.length < 8 || b.readUInt32BE(0) !== 0x89504e47) damaged();
  const out: Buffer[] = [b.subarray(0, 8)];
  let p = 8;
  let ended = false;
  let orientation = 0;
  while (p + 12 <= b.length) {
    const len = b.readUInt32BE(p);
    const type = b.toString('latin1', p + 4, p + 8);
    if (!/^[A-Za-z]{4}$/.test(type) || p + 12 + len > b.length) damaged();
    const chunk = b.subarray(p, p + 12 + len);
    const critical = type.charCodeAt(0) < 97; // uppercase first letter
    if (type === 'eXIf') orientation ||= tiffOrientation(chunk.subarray(8, 8 + len));
    if (type === 'IDAT' && orientation > 1) {
      out.push(pngChunk('eXIf', tiffWithOrientation(orientation)));
      orientation = -1; // written
    }
    if (critical || PNG_KEEP.has(type)) out.push(chunk);
    p += 12 + len;
    if (type === 'IEND') {
      ended = true;
      break;
    }
  }
  if (!ended) damaged();
  return Buffer.concat(out);
}

// ---------- WebP

const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);

export function stripWebp(b: Buffer): Buffer {
  if (b.length < 20 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') damaged();
  const end = Math.min(b.length, 8 + b.readUInt32LE(4));
  const chunks: Buffer[] = [];
  let p = 12;
  while (p + 8 <= end) {
    const type = b.toString('latin1', p, p + 4);
    const size = b.readUInt32LE(p + 4);
    const full = 8 + size + (size & 1);
    if (p + 8 + size > end) damaged();
    if (WEBP_KEEP.has(type)) {
      const c = Buffer.from(b.subarray(p, Math.min(p + full, end)));
      if (c.length < full) {
        // Pad a missing final byte.
        chunks.push(Buffer.concat([c, Buffer.alloc(full - c.length)]));
      } else chunks.push(c);
      if (type === 'VP8X' && size >= 1) chunks[chunks.length - 1][8] &= ~(0x08 | 0x04); // no EXIF, no XMP
    }
    p += full;
  }
  if (!chunks.some((c) => /^VP8[ LX]/.test(c.toString('latin1', 0, 4)))) damaged();
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'ascii');
  head.writeUInt32LE(4 + body.length, 4);
  head.write('WEBP', 8, 'ascii');
  return Buffer.concat([head, body]);
}

// ---------- GIF

/** Drops comments and application data other than the looping instruction. */
export function stripGif(b: Buffer): Buffer {
  if (b.length < 13 || b.toString('ascii', 0, 3) !== 'GIF') damaged();
  const out: Buffer[] = [];
  let p = 13;
  if (b[10] & 0x80) p += 3 * (1 << ((b[10] & 0x07) + 1));
  if (p > b.length) damaged();
  out.push(b.subarray(0, p));
  const subBlocks = (q: number) => {
    while (q < b.length && b[q] !== 0) q += b[q] + 1;
    if (q >= b.length) damaged();
    return q + 1;
  };
  while (p < b.length) {
    const t = b[p];
    if (t === 0x3b) {
      out.push(b.subarray(p, p + 1));
      return Buffer.concat(out);
    }
    if (t === 0x2c) {
      let q = p + 10;
      if (q > b.length) damaged();
      if (b[p + 9] & 0x80) q += 3 * (1 << ((b[p + 9] & 0x07) + 1));
      q = subBlocks(q + 1); // LZW minimum code size, then the image data
      out.push(b.subarray(p, q));
      p = q;
      continue;
    }
    if (t === 0x21) {
      const label = b[p + 1];
      const q = subBlocks(p + 2);
      const app = label === 0xff ? b.toString('latin1', p + 3, p + 14) : '';
      const keep = label === 0xf9 || label === 0x01 || app === 'NETSCAPE2.0' || app === 'ANIMEXTS1.0' || app === 'ICCRGBG1012';
      if (keep) out.push(b.subarray(p, q));
      p = q;
      continue;
    }
    damaged();
  }
  // No trailer: close the file.
  out.push(Buffer.from([0x3b]));
  return Buffer.concat(out);
}

/** Returns the image without metadata. AVIF is stored as it is (the dashboard re-encodes AVIF photos before upload). */
export function stripMetadata(data: Buffer, mime: string): Buffer {
  switch (mime) {
    case 'image/jpeg':
      return stripJpeg(data);
    case 'image/png':
      return stripPng(data);
    case 'image/webp':
      return stripWebp(data);
    case 'image/gif':
      return stripGif(data);
    default:
      return data;
  }
}
