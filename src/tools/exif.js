// Zero-dependency pure-JS JPEG EXIF/GPS inspector & binary-level lossless metadata scrubber.

function readU16(bytes, off, le) {
  return le ? (bytes[off] | (bytes[off + 1] << 8)) : ((bytes[off] << 8) | bytes[off + 1]);
}

function readU32(bytes, off, le) {
  return le
    ? ((bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)) >>> 0)
    : (((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0);
}

function readAscii(bytes, off, len) {
  let out = "";
  const end = Math.min(bytes.length, off + len);
  for (let i = off; i < end; i++) {
    if (bytes[i] === 0) break;
    out += String.fromCharCode(bytes[i]);
  }
  return out.trim();
}

function readRational(bytes, off, le) {
  if (off + 8 > bytes.length) return 0;
  const num = readU32(bytes, off, le);
  const den = readU32(bytes, off + 4, le);
  return den ? num / den : 0;
}

function dmsToDecimal(d, m, s, ref) {
  const val = d + m / 60 + s / 3600;
  return (ref === "S" || ref === "W") ? -val : val;
}

/**
 * Inspect EXIF / GPS / metadata segments inside a JPEG buffer.
 * @param {Uint8Array} bytes
 */
export function inspectJpegExif(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes[0] !== 0xFF || bytes[1] !== 0xD8) {
    throw new Error("Input is not a valid JPEG file (missing SOI 0xFFD8)");
  }

  const segments = [];
  const tags = {};
  let gps = null;
  let pos = 2;

  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xFF) break;
    while (pos < bytes.length && bytes[pos] === 0xFF) pos++;
    if (pos >= bytes.length) break;
    const marker = bytes[pos++];
    if (marker === 0xD9 || marker === 0xDA) break; // EOI or SOS (image scan starts)
    if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) continue;
    if (pos + 2 > bytes.length) break;
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    if (segLen < 2 || pos + segLen > bytes.length) break;

    const payloadStart = pos + 2;
    const payloadLen = segLen - 2;

    if ((marker >= 0xE1 && marker <= 0xEF) || marker === 0xFE) {
      const label = marker === 0xFE ? "COM" : `APP${marker - 0xE0}`;
      segments.push({ marker: `0xFF${marker.toString(16).toUpperCase()}`, label, bytes: segLen + 2 });

      // Parse APP1 Exif\0\0
      if (marker === 0xE1 && payloadLen >= 14 && readAscii(bytes, payloadStart, 4) === "Exif") {
        const tiff = payloadStart + 6;
        if (tiff + 8 <= payloadStart + payloadLen) {
          const le = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
          const ifd0Off = readU32(bytes, tiff + 4, le);
          const parseIfd = (relOff, table) => {
            const abs = tiff + relOff;
            if (abs + 2 > payloadStart + payloadLen) return {};
            const count = readU16(bytes, abs, le);
            const result = {};
            for (let i = 0; i < count; i++) {
              const entry = abs + 2 + i * 12;
              if (entry + 12 > payloadStart + payloadLen) break;
              const tagId = readU16(bytes, entry, le);
              const type = readU16(bytes, entry + 2, le);
              const num = readU32(bytes, entry + 4, le);
              const valOffField = entry + 8;
              const name = table[tagId];
              if (!name) continue;
              if (type === 2) { // ASCII
                const dataOff = num <= 4 ? valOffField : tiff + readU32(bytes, valOffField, le);
                if (dataOff + num <= payloadStart + payloadLen) {
                  result[name] = readAscii(bytes, dataOff, num);
                }
              } else if (type === 3 && num === 1) {
                result[name] = readU16(bytes, valOffField, le);
              } else if (type === 4 && num === 1) {
                result[name] = readU32(bytes, valOffField, le);
              } else if (type === 5 && num === 3) { // 3 rationals (GPS DMS)
                const dataOff = tiff + readU32(bytes, valOffField, le);
                if (dataOff + 24 <= payloadStart + payloadLen) {
                  result[name] = [
                    readRational(bytes, dataOff, le),
                    readRational(bytes, dataOff + 8, le),
                    readRational(bytes, dataOff + 16, le),
                  ];
                }
              }
            }
            return result;
          };

          const ifd0 = parseIfd(ifd0Off, {
            0x010F: "make",
            0x0110: "model",
            0x0131: "software",
            0x0132: "dateTime",
            0x0112: "orientation",
            0x8769: "_exifIfd",
            0x8825: "_gpsIfd",
          });
          for (const k of ["make", "model", "software", "dateTime", "orientation"]) {
            if (ifd0[k] !== undefined) tags[k] = ifd0[k];
          }
          if (Number.isInteger(ifd0._exifIfd)) {
            const exifSub = parseIfd(ifd0._exifIfd, {
              0x9003: "dateTimeOriginal",
              0xA434: "lensModel",
            });
            Object.assign(tags, exifSub);
          }
          if (Number.isInteger(ifd0._gpsIfd)) {
            const g = parseIfd(ifd0._gpsIfd, {
              0x0001: "latRef",
              0x0002: "lat",
              0x0003: "lonRef",
              0x0004: "lon",
            });
            if (Array.isArray(g.lat) && Array.isArray(g.lon)) {
              gps = {
                latitude: Number(dmsToDecimal(g.lat[0], g.lat[1], g.lat[2], g.latRef || "N").toFixed(6)),
                longitude: Number(dmsToDecimal(g.lon[0], g.lon[1], g.lon[2], g.lonRef || "E").toFixed(6)),
              };
            }
          }
        }
      }
    }

    pos += segLen;
  }

  return {
    hasMetadata: segments.length > 0,
    hasGps: Boolean(gps),
    gps,
    tags,
    metadataSegments: segments,
    totalMetadataBytes: segments.reduce((sum, s) => sum + s.bytes, 0),
  };
}

/**
 * Losslessly strip EXIF / XMP / IPTC / COM metadata segments from a JPEG without re-encoding pixels.
 * Preserves APP0 (JFIF) and optionally APP2 (ICC color profile) when keepIccProfile=true.
 * @param {Uint8Array} bytes
 * @param {{ keepIccProfile?: boolean }} [options]
 */
export function stripJpegExif(bytes, { keepIccProfile = true } = {}) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes[0] !== 0xFF || bytes[1] !== 0xD8) {
    throw new Error("Input is not a valid JPEG file (missing SOI 0xFFD8)");
  }

  const outChunks = [bytes.subarray(0, 2)]; // SOI
  let pos = 2;
  let removedSegments = 0;
  let removedBytes = 0;

  while (pos + 2 <= bytes.length) {
    if (bytes[pos] !== 0xFF) {
      outChunks.push(bytes.subarray(pos));
      break;
    }
    const markerStart = pos;
    while (pos < bytes.length && bytes[pos] === 0xFF) pos++;
    if (pos >= bytes.length) break;
    const marker = bytes[pos++];

    if (marker === 0xDA || marker === 0xD9) {
      // Start of Scan / EOI — keep entire remainder untouched (zero pixel recompression)
      outChunks.push(bytes.subarray(markerStart));
      break;
    }
    if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
      outChunks.push(bytes.subarray(markerStart, pos));
      continue;
    }
    if (pos + 2 > bytes.length) {
      outChunks.push(bytes.subarray(markerStart));
      break;
    }
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    const segEnd = pos + segLen;
    if (segLen < 2 || segEnd > bytes.length) {
      outChunks.push(bytes.subarray(markerStart));
      break;
    }

    const isIcc = marker === 0xE2 && segLen >= 16 && readAscii(bytes, pos + 2, 11) === "ICC_PROFILE";
    const shouldStrip = (marker === 0xFE) || (marker >= 0xE1 && marker <= 0xEF && !(keepIccProfile && isIcc));

    if (shouldStrip) {
      removedSegments++;
      removedBytes += segEnd - markerStart;
    } else {
      outChunks.push(bytes.subarray(markerStart, segEnd));
    }
    pos = segEnd;
  }

  const totalLen = outChunks.reduce((sum, c) => sum + c.length, 0);
  const cleaned = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of outChunks) {
    cleaned.set(chunk, offset);
    offset += chunk.length;
  }

  return {
    bytes: cleaned,
    originalBytes: bytes.length,
    cleanedBytes: cleaned.length,
    removedSegments,
    removedBytes,
  };
}
