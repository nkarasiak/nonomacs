import test from 'node:test';
import assert from 'node:assert/strict';
import { readMeta, formatExif } from '../src/meta.js';

// Build a TIFF block (the payload of a JPEG APP1 "Exif" segment).
// ifds: [{tags: [[tag, type, values]]}] where IFD0 can point to Exif (0x8769) / GPS (0x8825) IFDs by index.
function tiff(le, ifd0, exif = [], gps = []) {
  const size = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
  const bytes = [];
  const u16 = (v) => (le ? [v & 255, v >> 8] : [v >> 8, v & 255]);
  const u32 = (v) => (le ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]);
  const enc = (type, vals) =>
    type === 2 ? [...new TextEncoder().encode(vals), 0]
      : type === 3 ? vals.flatMap(u16)
        : type === 4 ? vals.flatMap(u32)
          : type === 5 ? vals.flatMap(([n, d]) => [...u32(n), ...u32(d)])
            : vals;
  // layout: header(8) | ifd0 | exif | gps | data
  const ifdLen = (n) => 2 + n * 12 + 4;
  const ifd0Tags = [...ifd0];
  if (exif.length) ifd0Tags.push([0x8769, 4, [0]]);
  if (gps.length) ifd0Tags.push([0x8825, 4, [0]]);
  const offs = [8];
  offs.push(offs[0] + ifdLen(ifd0Tags.length));
  offs.push(offs[1] + (exif.length ? ifdLen(exif.length) : 0));
  let data = offs[2] + (gps.length ? ifdLen(gps.length) : 0);
  if (exif.length) ifd0Tags.find((t) => t[0] === 0x8769)[2] = [offs[1]];
  if (gps.length) ifd0Tags.find((t) => t[0] === 0x8825)[2] = [offs[2]];
  const tail = [];
  bytes.push(...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8));
  for (const tags of [ifd0Tags, exif, gps]) {
    if (!tags.length) continue;
    bytes.push(...u16(tags.length));
    for (const [tag, type, vals] of tags) {
      const v = enc(type, vals);
      const count = type === 2 ? v.length : type === 5 ? vals.length : vals.length;
      bytes.push(...u16(tag), ...u16(type), ...u32(count));
      if (count * size[type] <= 4) bytes.push(...v, ...Array(4 - v.length).fill(0));
      else { bytes.push(...u32(data)); tail.push(...v); data += v.length; }
    }
    bytes.push(...u32(0));
  }
  return [...bytes, ...tail];
}

function jpeg(app1, w, h) {
  const seg = (m, body) => [0xff, m, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
  const exif = app1 ? seg(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, ...app1]) : [];
  const app0 = seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const sof = seg(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return new Uint8Array([0xff, 0xd8, ...app0, ...exif, ...seg(0xdb, Array(65).fill(1)), ...sof, 0xff, 0xda, 0, 2, 1, 2, 3]).buffer;
}

for (const le of [false, true]) {
  test(`JPEG with Exif (${le ? 'little' : 'big'} endian): size, orientation, tags, GPS`, () => {
    const app1 = tiff(
      le,
      [[0x010f, 2, 'NIKON CORPORATION'], [0x0110, 2, 'NIKON Z 6_2'], [0x0112, 3, [6]]],
      [[0x829a, 5, [[1, 250]]], [0x829d, 5, [[80, 10]]], [0x8827, 3, [100]], [0x920a, 5, [[350, 10]]], [0x9003, 2, '2026:08:14 18:42:07'], [0xa434, 2, 'NIKKOR Z 24-70mm f/4 S']],
      [[1, 2, 'N'], [2, 5, [[46, 1], [24, 1], [3600, 100]]], [3, 2, 'E'], [4, 5, [[11, 1], [50, 1], [2400, 100]]]],
    );
    const m = readMeta(jpeg(app1, 6000, 4000));
    assert.equal(m.type, 'jpeg');
    assert.equal(m.orientation, 6);
    assert.deepEqual([m.width, m.height], [4000, 6000], 'orientation 6 swaps the displayed size');
    assert.equal(m.exif.Make, 'NIKON CORPORATION');
    assert.equal(m.exif.Model, 'NIKON Z 6_2');
    assert.deepEqual(m.exif.ExposureTime, 1 / 250);
    assert.equal(m.exif.FNumber, 8);
    assert.equal(m.exif.ISO, 100);
    assert.equal(m.exif.LensModel, 'NIKKOR Z 24-70mm f/4 S');
    assert.ok(Math.abs(m.exif.GPSLatitude - (46 + 24 / 60 + 36 / 3600)) < 1e-9);
    assert.ok(Math.abs(m.exif.GPSLongitude - (11 + 50 / 60 + 24 / 3600)) < 1e-9);
    const rows = Object.fromEntries(formatExif(m.exif));
    assert.equal(rows.Camera, 'NIKON Z 6_2'); // model already names the maker
    assert.equal(rows.Exposure, '1/250 s · f/8 · ISO 100');
    assert.equal(rows.Focal, '35 mm');
    assert.equal(rows.Taken, '2026-08-14 18:42:07');
    assert.equal(rows.GPS, '46.41000° N, 11.84000° E');
  });
}

test('JPEG without Exif: size only, orientation 1', () => {
  const m = readMeta(jpeg(null, 640, 480));
  assert.deepEqual([m.width, m.height, m.orientation], [640, 480, 1]);
  assert.deepEqual(m.exif, {});
});

test('a JPEG cut before its SOF asks for more bytes', () => {
  const full = new Uint8Array(jpeg(null, 640, 480));
  assert.equal(readMeta(full.slice(0, 40).buffer).needMore, true);
});

test('corrupt Exif does not throw and still gives the size', () => {
  const app1 = [0x4d, 0x4d, 0, 42, 0xff, 0xff, 0xff, 0xf0];
  const m = readMeta(jpeg(app1, 100, 50));
  assert.deepEqual([m.width, m.height], [100, 50]);
});

test('PNG, GIF, WebP (VP8, VP8L, VP8X), BMP sizes', () => {
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x0b, 0xb8, 0, 0, 0x07, 0xd0]);
  assert.deepEqual(pick(readMeta(png.buffer)), ['png', 3000, 2000]);

  const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x40, 0x01, 0xf0, 0x00]);
  assert.deepEqual(pick(readMeta(gif.buffer)), ['gif', 320, 240]);

  const riff = (fourcc, body) => new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, ...fourcc, 0, 0, 0, 0, ...body]);
  const vp8 = riff([0x56, 0x50, 0x38, 0x20], [0, 0, 0, 0x9d, 0x01, 0x2a, 0x20, 0x03, 0x58, 0x02]);
  assert.deepEqual(pick(readMeta(vp8.buffer)), ['webp', 800, 600]);
  // VP8L: 14-bit width-1 and height-1 packed after the 0x2f signature: 800x600
  const w = 799, h = 599;
  const bits = w | (h << 14);
  const vp8l = riff([0x56, 0x50, 0x38, 0x4c], [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255, 0, 0, 0, 0, 0]);
  assert.deepEqual(pick(readMeta(vp8l.buffer)), ['webp', 800, 600]);
  const vp8x = riff([0x56, 0x50, 0x38, 0x58], [0, 0, 0, 0, 0x1f, 0x03, 0x00, 0x57, 0x02, 0x00]);
  assert.deepEqual(pick(readMeta(vp8x.buffer)), ['webp', 800, 600]);

  const bmp = new Uint8Array(26);
  const dv = new DataView(bmp.buffer);
  bmp.set([0x42, 0x4d]);
  dv.setInt32(18, 1024, true);
  dv.setInt32(22, -768, true); // top-down BMPs store a negative height
  assert.deepEqual(pick(readMeta(bmp.buffer)), ['bmp', 1024, 768]);
});

test('unknown data gives no size', () => {
  const m = readMeta(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).buffer);
  assert.equal(m.width, undefined);
  assert.equal(m.needMore, undefined);
});

const pick = (m) => [m.type, m.width, m.height];

test('formatExif survives tags stored with the wrong type (crafted or broken files)', () => {
  for (const x of [{ Make: 5 }, { DateTime: 3 }, { Make: 'A', Model: [1, 2] }, { LensModel: 7, Software: [1], DateTimeOriginal: 9 }]) {
    assert.doesNotThrow(() => formatExif(x), JSON.stringify(x));
  }
  assert.deepEqual(Object.fromEntries(formatExif({ Make: 'Canon', Model: 42 })), { Camera: 'Canon' });
});

test('the small JPEG a camera stores in the photo: found, or left out if it is not whole (D93)', () => {
  const small = [0xff, 0xd8, 1, 2, 3, 0xff, 0xd9];
  const app1 = (le, length) => { // IFD0 with the orientation, then IFD1 with the preview's place and length
    const u16 = (v) => (le ? [v & 255, v >> 8] : [v >> 8, v & 255]), u32 = (v) => (le ? [...u16(v & 65535), ...u16(v >>> 16)] : [...u16(v >>> 16), ...u16(v & 65535)]);
    return [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(1), ...u16(0x112), ...u16(3), ...u32(1), ...u16(6), 0, 0, ...u32(26),
      ...u16(2), ...u16(0x201), ...u16(4), ...u32(1), ...u32(56), ...u16(0x202), ...u16(4), ...u32(1), ...u32(length), ...u32(0), ...small];
  };
  for (const le of [true, false]) {
    const buf = jpeg(app1(le, small.length), 6000, 4000), m = readMeta(buf);
    assert.deepEqual([...new Uint8Array(buf, m.thumb.at, m.thumb.length)], small);
    assert.deepEqual([m.orientation, m.width, m.exif], [6, 4000, { Orientation: 6 }], 'the rest as before');
    for (const bad of [0, 5000]) assert.equal('thumb' in readMeta(jpeg(app1(le, bad), 6000, 4000)), false, `length ${bad}`);
  }
});
