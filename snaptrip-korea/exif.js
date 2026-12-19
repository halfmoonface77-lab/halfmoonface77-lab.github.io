/* SnapTrip Korea — lightweight pure-JS EXIF reader (no external libraries, works offline).
 *
 * Reads GPS coordinates and capture time from JPEG APP1 (Exif) segments.
 * Exposes: window.KPTExif.parse(arrayBufferOrUint8Array) →
 *          { gps: { lat, lng, alt? } | null, takenAt: string | null, make: string | null }
 *
 * EXIF must be read from the ORIGINAL file, before the canvas re-encodes the image
 * (canvas drops metadata). HEIC/PNG and stripped JPEGs simply return gps: null.
 */
(function (global) {
  'use strict';

  function toBytes(input) {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (input && input.buffer instanceof ArrayBuffer) return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
    return null;
  }

  function typeSize(t) {
    switch (t) {
      case 1: case 2: case 6: case 7: return 1; // BYTE, ASCII, SBYTE, UNDEFINED
      case 3: case 8: return 2;                 // SHORT, SSHORT
      case 4: case 9: case 11: return 4;        // LONG, SLONG, FLOAT
      case 5: case 10: case 12: return 8;       // RATIONAL, SRATIONAL, DOUBLE
      default: return 0;
    }
  }

  function readIfd(view, ifdOffset, little) {
    const out = [];
    if (ifdOffset < 8 || ifdOffset + 2 > view.byteLength) return out;
    const count = view.getUint16(ifdOffset, little);
    for (let i = 0; i < count; i++) {
      const eo = ifdOffset + 2 + i * 12;
      if (eo + 12 > view.byteLength) break;
      out.push({
        tag: view.getUint16(eo, little),
        type: view.getUint16(eo + 2, little),
        count: view.getUint32(eo + 4, little),
        entry: eo,
        value: view.getUint32(eo + 8, little)
      });
    }
    return out;
  }

  function valueOffset(e) {
    const size = typeSize(e.type) * e.count;
    if (size > 0 && size <= 4) return e.entry + 8; // stored inline in the 4-byte value field
    return e.value;
  }

  function readAscii(view, e) {
    const off = valueOffset(e);
    let s = '';
    for (let i = 0; i < e.count && off + i < view.byteLength; i++) {
      const c = view.getUint8(off + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.trim();
  }

  function readNumbers(view, e, little) {
    const out = [];
    let off = valueOffset(e);
    for (let i = 0; i < e.count; i++) {
      let num;
      let den = 1;
      if (e.type === 5) { // RATIONAL
        if (off + 8 > view.byteLength) return null;
        num = view.getUint32(off, little);
        den = view.getUint32(off + 4, little);
        off += 8;
      } else if (e.type === 10) { // SRATIONAL
        if (off + 8 > view.byteLength) return null;
        num = view.getInt32(off, little);
        den = view.getInt32(off + 4, little);
        off += 8;
      } else if (e.type === 3) { // SHORT
        if (off + 2 > view.byteLength) return null;
        num = view.getUint16(off, little);
        off += 2;
      } else if (e.type === 4) { // LONG
        if (off + 4 > view.byteLength) return null;
        num = view.getUint32(off, little);
        off += 4;
      } else if (e.type === 1) { // BYTE
        if (off + 1 > view.byteLength) return null;
        num = view.getUint8(off);
        off += 1;
      } else {
        return null;
      }
      out.push(den ? num / den : 0);
    }
    return out;
  }

  function parseTiff(bytes, tiffStart) {
    const result = { gps: null, takenAt: null, make: null };
    if (tiffStart + 8 > bytes.length) return result;
    const view = new DataView(bytes.buffer, bytes.byteOffset + tiffStart, bytes.length - tiffStart);
    const order = view.getUint16(0, false);
    const little = order === 0x4949; // "II"
    if (!little && order !== 0x4D4D) return result; // "MM"
    if (view.getUint16(2, little) !== 42) return result;
    const ifd0 = view.getUint32(4, little);
    const entries0 = readIfd(view, ifd0, little);

    let gpsIfd = 0;
    let exifIfd = 0;
    for (let i = 0; i < entries0.length; i++) {
      const e = entries0[i];
      if (e.tag === 0x8825) gpsIfd = e.value;      // GPS IFD pointer
      else if (e.tag === 0x8769) exifIfd = e.value; // Exif IFD pointer
      else if (e.tag === 0x010F) result.make = readAscii(view, e);
    }

    if (gpsIfd) {
      const tags = {};
      const gpsEntries = readIfd(view, gpsIfd, little);
      for (let i = 0; i < gpsEntries.length; i++) tags[gpsEntries[i].tag] = gpsEntries[i];
      const latRef = tags[1] ? readAscii(view, tags[1]) : 'N';
      const lonRef = tags[3] ? readAscii(view, tags[3]) : 'E';
      const latParts = tags[2] ? readNumbers(view, tags[2], little) : null;
      const lonParts = tags[4] ? readNumbers(view, tags[4], little) : null;
      if (latParts && lonParts && latParts.length >= 3 && lonParts.length >= 3) {
        const lat = latParts[0] + latParts[1] / 60 + latParts[2] / 3600;
        const lng = lonParts[0] + lonParts[1] / 60 + lonParts[2] / 3600;
        if (isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)) {
          const gps = {
            lat: lat * (/S/i.test(latRef) ? -1 : 1),
            lng: lng * (/W/i.test(lonRef) ? -1 : 1)
          };
          if (tags[6]) {
            const alt = readNumbers(view, tags[6], little);
            if (alt && alt.length) gps.alt = alt[0];
          }
          result.gps = gps;
        }
      }
    }

    if (exifIfd) {
      const exifEntries = readIfd(view, exifIfd, little);
      for (let i = 0; i < exifEntries.length; i++) {
        const e = exifEntries[i];
        if (e.tag === 0x9003) result.takenAt = readAscii(view, e);      // DateTimeOriginal
        else if (e.tag === 0x9004 && !result.takenAt) result.takenAt = readAscii(view, e);
      }
    }
    return result;
  }

  function parse(input) {
    try {
      const bytes = toBytes(input);
      if (!bytes || bytes.length < 4) return { gps: null, takenAt: null, make: null };
      // JPEG must start with SOI (FF D8)
      if (bytes[0] !== 0xFF || bytes[1] !== 0xD8) return { gps: null, takenAt: null, make: null };
      let offset = 2;
      while (offset + 4 <= bytes.length) {
        if (bytes[offset] !== 0xFF) break; // lost sync
        let marker = bytes[offset + 1];
        while (marker === 0xFF) { // fill bytes
          offset += 1;
          marker = bytes[offset + 1];
        }
        if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
          offset += 2;
          continue;
        }
        if (marker === 0xDA || marker === 0xD9) break; // start of scan / end of image
        const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
        if (segLen < 2) break;
        if (marker === 0xE1 && segLen >= 8) {
          const s = offset + 4;
          if (s + 6 <= bytes.length &&
              bytes[s] === 0x45 && bytes[s + 1] === 0x78 && bytes[s + 2] === 0x69 &&
              bytes[s + 3] === 0x66 && bytes[s + 4] === 0x00 && bytes[s + 5] === 0x00) {
            return parseTiff(bytes, s + 6);
          }
        }
        offset += 2 + segLen;
      }
    } catch (err) {
      /* malformed EXIF must never break photo upload */
    }
    return { gps: null, takenAt: null, make: null };
  }

  global.KPTExif = Object.freeze({ parse: parse });
})(typeof globalThis !== 'undefined' ? globalThis : this);
