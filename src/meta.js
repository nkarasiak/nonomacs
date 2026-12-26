// Image size, orientation and Exif from the first bytes of a file, without decoding it (docs/DECISIONS.md D10, D13).
// readMeta(arrayBuffer) -> {type, width, height, orientation, exif, thumb?: {at, length}} (thumb: the camera's own small JPEG) or {needMore: true} if the buffer ends too early.

const EXIF_TAGS = {
  0x010f: 'Make', 0x0110: 'Model', 0x0112: 'Orientation', 0x0131: 'Software', 0x0132: 'DateTime',
  0x013b: 'Artist', 0x8298: 'Copyright', 0x829a: 'ExposureTime', 0x829d: 'FNumber', 0x8827: 'ISO',
  0x9003: 'DateTimeOriginal', 0x9204: 'ExposureBias', 0x9209: 'Flash', 0x920a: 'FocalLength',
  0xa405: 'FocalLength35', 0xa433: 'LensMake', 0xa434: 'LensModel',
};
const GPS_TAGS = { 1: 'GPSLatitudeRef', 2: 'GPSLatitude', 3: 'GPSLongitudeRef', 4: 'GPSLongitude', 6: 'GPSAltitude' };
const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

export function readMeta(buf) {
  const b = new Uint8Array(buf);
  const dv = new DataView(buf);
  const at = (...sig) => sig.every((v, i) => b[i] === v);
  if (b.length < 10) return {};
  if (at(0xff, 0xd8)) return readJpeg(b, dv);
  if (at(0x89, 0x50, 0x4e, 0x47) && b.length >= 24) return { type: 'png', width: dv.getUint32(16), height: dv.getUint32(20), orientation: 1, exif: {} };
  if (at(0x47, 0x49, 0x46, 0x38)) return { type: 'gif', width: dv.getUint16(6, true), height: dv.getUint16(8, true), orientation: 1, exif: {} };
  if (at(0x42, 0x4d) && b.length >= 26) return { type: 'bmp', width: dv.getInt32(18, true), height: Math.abs(dv.getInt32(22, true)), orientation: 1, exif: {} };
  if (at(0x52, 0x49, 0x46, 0x46) && b.length >= 30 && dv.getUint32(8) === 0x57454250) return readWebp(b, dv);
  return {};
}

function readWebp(b, dv) {
  const chunk = String.fromCharCode(...b.subarray(12, 16));
  const base = { type: 'webp', orientation: 1, exif: {} };
  if (chunk === 'VP8 ') return { ...base, width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
  if (chunk === 'VP8L') {
    const bits = dv.getUint32(21, true);
    return { ...base, width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') {
    const u24 = (o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
    return { ...base, width: u24(24) + 1, height: u24(27) + 1 };
  }
  return {};
}

function readJpeg(b, dv) {
  let exif = {}, thumb;
  for (let o = 2; o + 4 <= b.length;) {
    if (b[o] !== 0xff) return {}; // not a marker: corrupt file
    const m = b[o + 1];
    if (m === 0xff) { o++; continue; } // fill byte
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7)) { o += 2; continue; }
    const len = dv.getUint16(o + 2);
    if (m === 0xe1 && o + 4 + len <= b.length && dv.getUint32(o + 4) === 0x45786966) {
      const { ThumbAt, ThumbLength, ...tags } = readTiff(new DataView(b.buffer, b.byteOffset + o + 10, len - 8)), at = o + 10 + ThumbAt;
      exif = tags;
      if (ThumbLength > 0 && ThumbAt + ThumbLength <= len - 8 && b[at] === 0xff && b[at + 1] === 0xd8) thumb = { at, length: ThumbLength };
    }
    // SOF markers carry the size; C4 (DHT), C8 (JPG) and CC (DAC) share the range but are not SOFs.
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (o + 9 > b.length) return { needMore: true };
      const h = dv.getUint16(o + 5), w = dv.getUint16(o + 7);
      const orientation = exif.Orientation >= 1 && exif.Orientation <= 8 ? exif.Orientation : 1;
      const swap = orientation >= 5;
      return { type: 'jpeg', width: swap ? h : w, height: swap ? w : h, orientation, exif, ...(thumb && { thumb }) };
    }
    if (m === 0xda) return {}; // image data started with no SOF
    o += 2 + len;
  }
  return { needMore: true };
}

// TIFF structure inside APP1. Bad offsets are skipped rather than thrown: metadata is optional.
function readTiff(dv) {
  const out = {};
  try {
    const le = dv.getUint16(0) === 0x4949;
    const u16 = (o) => dv.getUint16(o, le);
    const u32 = (o) => dv.getUint32(o, le);
    const value = (type, count, o) => {
      const read = (i) => {
        const p = o + i * TYPE_SIZE[type];
        switch (type) {
          case 3: return u16(p);
          case 4: return u32(p);
          case 9: return dv.getInt32(p, le);
          case 5: return u32(p) / u32(p + 4);
          case 10: return dv.getInt32(p, le) / dv.getInt32(p + 4, le);
          default: return dv.getUint8(p);
        }
      };
      if (type === 2) {
        let s = '';
        for (let i = 0; i < count; i++) { const c = dv.getUint8(o + i); if (!c) break; s += String.fromCharCode(c); }
        return s.trim();
      }
      if (type === 7) return undefined;
      const vals = Array.from({ length: Math.min(count, 16) }, (_, i) => read(i));
      return vals.length === 1 ? vals[0] : vals;
    };
    const ifd = (start, names) => {
      const n = u16(start);
      const ptr = { next: start + 2 + n * 12 };
      for (let i = 0; i < n; i++) {
        const e = start + 2 + i * 12;
        const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
        if (!TYPE_SIZE[type]) continue;
        const o = count * TYPE_SIZE[type] <= 4 ? e + 8 : u32(e + 8);
        if (tag === 0x8769 || tag === 0x8825) ptr[tag] = u32(e + 8);
        else if (names[tag]) {
          try { out[names[tag]] = value(type, count, o); } catch { /* bad offset: skip this tag */ }
        }
      }
      return ptr;
    };
    const ptr = ifd(u32(4), EXIF_TAGS);
    try { const ifd1 = u32(ptr.next); if (ifd1) ifd(ifd1, { 0x0201: 'ThumbAt', 0x0202: 'ThumbLength' }); } catch { /* no preview */ }
    if (ptr[0x8769]) try { ifd(ptr[0x8769], EXIF_TAGS); } catch { /* corrupt sub-IFD */ }
    if (ptr[0x8825]) try { ifd(ptr[0x8825], GPS_TAGS); } catch { /* corrupt GPS IFD */ }
  } catch { /* corrupt header */ }

  const dms = (v, ref, neg) => (Array.isArray(v) ? (v[0] + (v[1] || 0) / 60 + (v[2] || 0) / 3600) * (ref === neg ? -1 : 1) : undefined);
  if (out.GPSLatitude !== undefined) out.GPSLatitude = dms(out.GPSLatitude, out.GPSLatitudeRef, 'S');
  if (out.GPSLongitude !== undefined) out.GPSLongitude = dms(out.GPSLongitude, out.GPSLongitudeRef, 'W');
  return out;
}

const num = (v, d = 1) => (Number.isFinite(v) ? String(+v.toFixed(d)) : undefined);

// Rows for the Exif panel: [[label, text]], only for the values present.
export function formatExif(exif) {
  // a crafted or broken file can store a text tag as numbers: keep text tags only when they are strings
  const TEXT = ['Make', 'Model', 'Software', 'DateTime', 'DateTimeOriginal', 'Artist', 'Copyright', 'LensMake', 'LensModel'];
  const x = { ...exif };
  for (const k of TEXT) if (typeof x[k] !== 'string') delete x[k];
  const rows = [];
  const add = (label, v) => v !== undefined && v !== '' && rows.push([label, v]);
  const model = x.Model || '';
  add('Camera', x.Make && !model.toLowerCase().startsWith(x.Make.split(' ')[0].toLowerCase()) ? `${x.Make} ${model}`.trim() : model || x.Make);
  add('Lens', x.LensModel);
  const exp = Number.isFinite(x.ExposureTime) && x.ExposureTime > 0
    ? x.ExposureTime >= 1 ? `${num(x.ExposureTime)} s` : `1/${Math.round(1 / x.ExposureTime)} s`
    : undefined;
  add('Exposure', [exp, Number.isFinite(x.FNumber) && `f/${num(x.FNumber)}`, Number.isFinite(x.ISO) && `ISO ${x.ISO}`].filter(Boolean).join(' · ') || undefined);
  if (Number.isFinite(x.ExposureBias) && x.ExposureBias) add('Bias', `${x.ExposureBias > 0 ? '+' : ''}${num(x.ExposureBias)} EV`);
  add('Focal', Number.isFinite(x.FocalLength) ? `${num(x.FocalLength)} mm${x.FocalLength35 ? ` (${x.FocalLength35} mm FF)` : ''}` : undefined);
  const date = x.DateTimeOriginal || x.DateTime;
  add('Taken', date ? date.replace(/^(\d{4}):(\d\d):(\d\d)/, '$1-$2-$3') : undefined);
  if (Number.isFinite(x.GPSLatitude) && Number.isFinite(x.GPSLongitude)) {
    add('GPS', `${Math.abs(x.GPSLatitude).toFixed(5)}° ${x.GPSLatitude < 0 ? 'S' : 'N'}, ${Math.abs(x.GPSLongitude).toFixed(5)}° ${x.GPSLongitude < 0 ? 'W' : 'E'}`);
  }
  add('Software', x.Software);
  add('Artist', x.Artist);
  add('Copyright', x.Copyright);
  return rows;
}
