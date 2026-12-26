// Pure-JS ISO BMFF (MP4) Timed Text (tx3g / mov_text) soft-subtitle track muxer.
// Zero external dependencies; preserves +faststart and works with progressive MP4
// (moov before or after mdat), fragmented fMP4 (moov + mvex + moof/mdat), and
// chained multi-track subtitle embedding.

const enc = new TextEncoder();
const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const fourcc = (bytes, offset) => String.fromCharCode(...bytes.subarray(offset, offset + 4));

const MAX_BOXES = 100_000;

const LANG_MAP = {
  zh: "zho", en: "eng", ja: "jpn", ko: "kor", es: "spa", fr: "fra", de: "deu",
  ru: "rus", pt: "por", it: "ita", ar: "ara", hi: "hin", th: "tha", vi: "vie",
  id: "ind", ms: "msa", tr: "tur", pl: "pol", nl: "nld", sv: "swe", da: "dan",
  fi: "fin", no: "nor", nb: "nob", uk: "ukr", he: "heb", el: "ell", cs: "ces",
  ro: "ron", hu: "hun", sk: "slk", sl: "slv", hr: "hrv", sr: "srp", bg: "bul",
  ca: "cat", et: "est", lt: "lit", lv: "lav", fa: "fas", fil: "fil", tl: "tgl",
};

function readUint64(dv, offset) {
  const value = Number(dv.getBigUint64(offset));
  if (!Number.isSafeInteger(value)) {
    throw new Error("MP4 box size exceeds Number.MAX_SAFE_INTEGER");
  }
  return value;
}

/**
 * Parse contiguous ISO BMFF (MP4) boxes within [start, end).
 * @param {Uint8Array} bytes
 * @param {number} [start=0]
 * @param {number} [end=bytes.length]
 * @returns {Array<{ type: string, start: number, end: number, data: number }>}
 */
export function mp4Boxes(bytes, start = 0, end = bytes.length) {
  const boxes = [];
  const dv = view(bytes);
  for (let pos = start; pos < end;) {
    if (pos + 8 > end) {
      throw new Error("Truncated MP4 box header");
    }
    let size = dv.getUint32(pos);
    let headerSize = 8;
    if (size === 1) {
      if (pos + 16 > end) {
        throw new Error("Truncated 64-bit MP4 box header");
      }
      size = readUint64(dv, pos + 8);
      headerSize = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < headerSize || pos + size > end) {
      throw new Error("Invalid MP4 box size");
    }
    boxes.push({
      type: fourcc(bytes, pos + 4),
      start: pos,
      end: pos + size,
      data: pos + headerSize,
    });
    pos += size;
    if (boxes.length > MAX_BOXES) {
      throw new Error("MP4 box count exceeds safety limit");
    }
  }
  return boxes;
}

/**
 * Encode a BCP-47 / ISO 639-1 / ISO 639-2 language tag into a 15-bit packed
 * ISO BMFF mdhd language code (3 x 5-bit characters minus 0x60).
 * @param {string} [lang="und"]
 * @returns {number}
 */
export function iso6392Code(lang = "und") {
  const base = String(lang || "und").toLowerCase().split(/[-_]/)[0];
  const code = LANG_MAP[base] || (/^[a-z]{3}$/.test(base) ? base : "und");
  return (((code.charCodeAt(0) - 96) & 31) << 10) |
    (((code.charCodeAt(1) - 96) & 31) << 5) |
    ((code.charCodeAt(2) - 96) & 31);
}

function concatBytes(parts) {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function makeBox(type, parts) {
  const body = concatBytes(parts);
  const out = new Uint8Array(8 + body.length);
  view(out).setUint32(0, out.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  return out;
}

function makeFullBox(type, version, flags, payloadParts) {
  const header = new Uint8Array(4);
  header[0] = version & 0xff;
  header[1] = (flags >> 16) & 0xff;
  header[2] = (flags >> 8) & 0xff;
  header[3] = flags & 0xff;
  return makeBox(type, [header, ...payloadParts]);
}

function makeMdat64(payload) {
  const header = new Uint8Array(16);
  const dv = view(header);
  dv.setUint32(0, 1);
  header.set([109, 100, 97, 116], 4); // "mdat"
  dv.setBigUint64(8, BigInt(16 + payload.length));
  return concatBytes([header, payload]);
}

function buildTx3gSamples(cues, movieDurationMs) {
  const clean = (cues || [])
    .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start && c.text)
    .map((c) => ({
      startMs: Math.max(0, Math.round(c.start * 1000)),
      endMs: Math.round(c.end * 1000),
      text: String(c.text).trim(),
    }))
    .filter((c) => c.endMs > c.startMs && c.text)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  if (!clean.length) {
    throw new Error("No valid subtitle cues to embed into MP4");
  }

  // Flatten overlapping cues by trimming previous cue end to next cue start (tx3g is strictly sequential)
  const seq = [];
  for (const cue of clean) {
    if (seq.length) {
      const prev = seq[seq.length - 1];
      if (cue.startMs < prev.endMs) {
        if (cue.startMs === prev.startMs) {
          prev.text = prev.text + "\n" + cue.text;
          prev.endMs = Math.max(prev.endMs, cue.endMs);
          continue;
        }
        prev.endMs = cue.startMs;
      }
    }
    if (cue.endMs > cue.startMs) seq.push({ ...cue });
  }

  const samples = [];
  let cursorMs = 0;
  const emptySample = new Uint8Array([0, 0]);

  for (const cue of seq) {
    if (cue.startMs > cursorMs) {
      samples.push({ durationMs: cue.startMs - cursorMs, data: emptySample });
      cursorMs = cue.startMs;
    }
    const textBytes = enc.encode(cue.text);
    const len = Math.min(textBytes.length, 65535);
    const sample = new Uint8Array(2 + len);
    view(sample).setUint16(0, len);
    sample.set(textBytes.subarray(0, len), 2);
    const dur = Math.max(1, cue.endMs - cursorMs);
    samples.push({ durationMs: dur, data: sample });
    cursorMs += dur;
  }

  const finalEnd = Math.max(cursorMs + 100, Math.round(movieDurationMs || 0));
  if (finalEnd > cursorMs) {
    samples.push({ durationMs: finalEnd - cursorMs, data: emptySample });
    cursorMs = finalEnd;
  }
  return { samples, totalDurationMs: cursorMs };
}

function buildTx3gTrak({
  trackId,
  movieTimescale,
  movieDuration,
  samples,
  totalDurationMs,
  language,
  trackName,
  width,
  height,
  payloadBaseOffset,
  fontSize,
  fontName,
}) {
  const tkhdDuration = Math.max(
    movieDuration,
    Math.round((totalDurationMs / 1000) * movieTimescale),
  );
  const subHeight = Math.max(60, Math.round((height || 720) * 0.15));
  const subWidth = width || 1280;

  // tkhd (version 0, flags = 3: enabled + in_movie)
  const tkhdBody = new Uint8Array(80);
  const tkhdDv = view(tkhdBody);
  tkhdDv.setUint32(8, trackId); // track_ID
  tkhdDv.setUint32(16, Math.min(0xffffffff, tkhdDuration)); // duration
  tkhdDv.setInt16(32, -1); // layer = -1 (above video)
  tkhdDv.setInt16(34, 2); // alternate_group
  // Identity matrix (1, 0, 0, 0, 1, 0, 0, yOffset, 0x40000000)
  tkhdDv.setUint32(36, 0x00010000);
  tkhdDv.setUint32(52, 0x00010000);
  tkhdDv.setUint32(64, ((Math.max(0, (height || 720) - subHeight)) << 16) >>> 0);
  tkhdDv.setUint32(68, 0x40000000);
  tkhdDv.setUint32(72, (subWidth << 16) >>> 0); // width 16.16 fixed
  tkhdDv.setUint32(76, (subHeight << 16) >>> 0); // height 16.16 fixed
  const tkhd = makeFullBox("tkhd", 0, 3, [tkhdBody]);

  // mdhd (version 0, timescale = 1000)
  const mdhdBody = new Uint8Array(20);
  const mdhdDv = view(mdhdBody);
  mdhdDv.setUint32(8, 1000); // timescale = 1000 (ms)
  mdhdDv.setUint32(12, Math.min(0xffffffff, totalDurationMs));
  mdhdDv.setUint16(16, iso6392Code(language));
  const mdhd = makeFullBox("mdhd", 0, 0, [mdhdBody]);

  // hdlr ("sbtl")
  const nameBytes = enc.encode((trackName || "Subtitles") + "\0");
  const hdlrBody = new Uint8Array(20 + nameBytes.length);
  hdlrBody.set([115, 98, 116, 108], 4); // "sbtl"
  hdlrBody.set(nameBytes, 20);
  const hdlr = makeFullBox("hdlr", 0, 0, [hdlrBody]);

  // nmhd (null media header)
  const nmhd = makeFullBox("nmhd", 0, 0, []);

  // dinf -> dref -> url (self-contained flag = 1)
  const urlBox = makeFullBox("url ", 0, 1, []);
  const drefCount = new Uint8Array(4);
  view(drefCount).setUint32(0, 1);
  const dref = makeFullBox("dref", 0, 0, [drefCount, urlBox]);
  const dinf = makeBox("dinf", [dref]);

  // stsd -> tx3g sample entry + ftab
  const fontBytes = enc.encode(fontName || "Sans-Serif").subarray(0, 255);
  const ftabBody = new Uint8Array(2 + 2 + 1 + fontBytes.length);
  const ftabDv = view(ftabBody);
  ftabDv.setUint16(0, 1); // entry count = 1
  ftabDv.setUint16(2, 1); // font ID = 1
  ftabBody[4] = fontBytes.length;
  ftabBody.set(fontBytes, 5);
  const ftab = makeBox("ftab", [ftabBody]);

  const tx3gFixed = new Uint8Array(38);
  const tx3gDv = view(tx3gFixed);
  tx3gDv.setUint16(6, 1); // data_reference_index = 1
  tx3gDv.setUint32(8, 0); // displayFlags
  tx3gFixed[12] = 1; // horizontal-justification = center
  tx3gFixed[13] = 0xff; // vertical-justification = bottom (-1)
  // default-text-box: top, left, bottom, right
  tx3gDv.setInt16(18, 0);
  tx3gDv.setInt16(20, 0);
  tx3gDv.setInt16(22, subHeight);
  tx3gDv.setInt16(24, subWidth);
  // default-style-record (12 bytes): startChar, endChar, fontID=1, face=0, fontSize, rgba=white
  tx3gDv.setUint16(30, 1); // fontID
  tx3gFixed[33] = Math.max(8, Math.min(255, Math.round(fontSize || 24))); // fontSize
  tx3gFixed[34] = 255;
  tx3gFixed[35] = 255;
  tx3gFixed[36] = 255;
  tx3gFixed[37] = 255;
  const tx3g = makeBox("tx3g", [tx3gFixed, ftab]);

  const stsdCount = new Uint8Array(4);
  view(stsdCount).setUint32(0, 1);
  const stsd = makeFullBox("stsd", 0, 0, [stsdCount, tx3g]);

  // stts (run-length encoded sample durations)
  const sttsRuns = [];
  for (const s of samples) {
    if (sttsRuns.length && sttsRuns[sttsRuns.length - 1].dur === s.durationMs) {
      sttsRuns[sttsRuns.length - 1].count++;
    } else {
      sttsRuns.push({ count: 1, dur: s.durationMs });
    }
  }
  const sttsBody = new Uint8Array(4 + sttsRuns.length * 8);
  const sttsDv = view(sttsBody);
  sttsDv.setUint32(0, sttsRuns.length);
  sttsRuns.forEach((run, i) => {
    sttsDv.setUint32(4 + i * 8, run.count);
    sttsDv.setUint32(8 + i * 8, run.dur);
  });
  const stts = makeFullBox("stts", 0, 0, [sttsBody]);

  // stsc (1 chunk holding all samples)
  const stscBody = new Uint8Array(16);
  const stscDv = view(stscBody);
  stscDv.setUint32(0, 1); // entry_count
  stscDv.setUint32(4, 1); // first_chunk
  stscDv.setUint32(8, samples.length); // samples_per_chunk
  stscDv.setUint32(12, 1); // sample_description_index
  const stsc = makeFullBox("stsc", 0, 0, [stscBody]);

  // stsz
  const stszBody = new Uint8Array(8 + samples.length * 4);
  const stszDv = view(stszBody);
  stszDv.setUint32(0, 0); // variable sample_size
  stszDv.setUint32(4, samples.length);
  samples.forEach((s, i) => stszDv.setUint32(8 + i * 4, s.data.length));
  const stsz = makeFullBox("stsz", 0, 0, [stszBody]);

  // co64 (1 chunk pointing to payloadBaseOffset)
  const co64Body = new Uint8Array(12);
  const co64Dv = view(co64Body);
  co64Dv.setUint32(0, 1);
  co64Dv.setBigUint64(4, BigInt(payloadBaseOffset));
  const co64 = makeFullBox("co64", 0, 0, [co64Body]);

  const stbl = makeBox("stbl", [stsd, stts, stsc, stsz, co64]);
  const minf = makeBox("minf", [nmhd, dinf, stbl]);
  const mdia = makeBox("mdia", [mdhd, hdlr, minf]);
  return makeBox("trak", [tkhd, mdia]);
}

function shiftMoovChunkOffsets(moovBytes, delta, moovOriginalEnd) {
  if (!delta) return moovBytes;
  const copy = new Uint8Array(moovBytes.length);
  copy.set(moovBytes);
  const dv = view(copy);
  const threshold = BigInt(moovOriginalEnd);
  const bigDelta = BigInt(delta);

  function walk(start, end) {
    const boxes = mp4Boxes(copy, start, end);
    for (const b of boxes) {
      if (["moov", "trak", "mdia", "minf", "stbl"].includes(b.type)) {
        walk(b.data, b.end);
      } else if (b.type === "stco") {
        const count = dv.getUint32(b.data + 4);
        for (let i = 0; i < count; i++) {
          const pos = b.data + 8 + i * 4;
          const current = dv.getUint32(pos);
          if (current >= moovOriginalEnd) {
            const next = current + delta;
            if (next > 0xffffffff) {
              throw new Error("MP4 chunk offset exceeds 4 GiB stco limit");
            }
            dv.setUint32(pos, next);
          }
        }
      } else if (b.type === "co64") {
        const count = dv.getUint32(b.data + 4);
        for (let i = 0; i < count; i++) {
          const pos = b.data + 8 + i * 8;
          const current = dv.getBigUint64(pos);
          if (current >= threshold) {
            dv.setBigUint64(pos, current + bigDelta);
          }
        }
      }
    }
  }
  walk(0, copy.length);
  return copy;
}

function readMovieMeta(bytes, moovBox) {
  const children = mp4Boxes(bytes, moovBox.data, moovBox.end);
  const mvhd = children.find((b) => b.type === "mvhd");
  if (!mvhd) {
    throw new Error("Invalid MP4: missing mvhd box inside moov");
  }
  const dv = view(bytes);
  const ver = bytes[mvhd.data];
  const timescale = dv.getUint32(mvhd.data + (ver === 1 ? 20 : 12));
  const duration = ver === 1
    ? Number(dv.getBigUint64(mvhd.data + 24))
    : dv.getUint32(mvhd.data + 16);
  const nextTrackIdOffset = mvhd.end - 4;
  let maxTrackId = 0;
  let width = 0;
  let height = 0;
  for (const trak of children.filter((b) => b.type === "trak")) {
    const tChildren = mp4Boxes(bytes, trak.data, trak.end);
    const tkhd = tChildren.find((b) => b.type === "tkhd");
    if (tkhd) {
      const tVer = bytes[tkhd.data];
      const id = dv.getUint32(tkhd.data + (tVer === 1 ? 20 : 12));
      if (id > maxTrackId) maxTrackId = id;
      const w = dv.getUint32(tkhd.end - 8) >>> 16;
      const h = dv.getUint32(tkhd.end - 4) >>> 16;
      if (w > width) width = w;
      if (h > height) height = h;
    }
  }
  const declaredNext = dv.getUint32(nextTrackIdOffset);
  const nextTrackId = Math.max(declaredNext, maxTrackId + 1, 2);
  return { mvhd, timescale: timescale || 1000, duration, nextTrackId, width, height };
}

/**
 * Embed a soft-subtitle track (ISO BMFF tx3g / mov_text) into an existing MP4 byte buffer
 * without re-encoding video or audio streams.
 *
 * @param {Uint8Array | ArrayBuffer} mp4Bytes
 * @param {Array<{ start: number, end: number, text: string }>} cues
 * @param {{ language?: string, trackName?: string, fontSize?: number, fontName?: string }} [options]
 * @returns {Uint8Array}
 */
export function embedTx3gSubtitles(
  mp4Bytes,
  cues,
  { language = "und", trackName = "Subtitles", fontSize = 24, fontName = "Sans-Serif" } = {},
) {
  // Normalize Node.js Buffer to a plain Uint8Array view so .slice() always copies
  // instead of returning a shared Buffer view that mutates the caller's input.
  const bytes = mp4Bytes instanceof Uint8Array
    ? new Uint8Array(mp4Bytes.buffer, mp4Bytes.byteOffset, mp4Bytes.byteLength)
    : new Uint8Array(mp4Bytes);
  const top = mp4Boxes(bytes);
  const moovIdx = top.findIndex((b) => b.type === "moov");
  if (moovIdx === -1) {
    throw new Error("Invalid MP4: missing moov box");
  }
  const moovBox = top[moovIdx];
  const moovHeaderSize = moovBox.data - moovBox.start;
  const meta = readMovieMeta(bytes, moovBox);
  const movieDurationMs = Math.round((meta.duration / meta.timescale) * 1000);
  const { samples, totalDurationMs } = buildTx3gSamples(cues, movieDurationMs);
  const subPayload = concatBytes(samples.map((s) => s.data));
  const subMdat = makeMdat64(subPayload);

  // Measure new trak size (payloadBaseOffset uses 64-bit co64 so trak byte length is constant)
  const dummyTrak = buildTx3gTrak({
    trackId: meta.nextTrackId,
    movieTimescale: meta.timescale,
    movieDuration: meta.duration,
    samples,
    totalDurationMs,
    language,
    trackName,
    width: meta.width,
    height: meta.height,
    payloadBaseOffset: 0,
    fontSize,
    fontName,
  });

  const origMoovRaw = bytes.slice(moovBox.start, moovBox.end);
  const rebuiltMoovSize = 8 + (origMoovRaw.length - moovHeaderSize) + dummyTrak.length;
  const deltaMoov = rebuiltMoovSize - origMoovRaw.length;

  // Shift any absolute chunk offsets (stco/co64) pointing at or after the original moov end.
  // - Progressive +faststart (moov before mdat): shifts video/audio offsets cleanly.
  // - Progressive non-faststart (mdat before moov): offsets < moovBox.end stay untouched.
  // - Fragmented fMP4 (mvex): video/audio stco is empty; any previously embedded tx3g co64 is shifted cleanly!
  const adjustedMoovRaw = shiftMoovChunkOffsets(origMoovRaw, deltaMoov, moovBox.end);

  // Update mvhd.next_track_ID in adjustedMoovRaw
  const adjChildren = mp4Boxes(adjustedMoovRaw, moovHeaderSize, adjustedMoovRaw.length);
  const adjMvhd = adjChildren.find((b) => b.type === "mvhd");
  view(adjustedMoovRaw).setUint32(adjMvhd.end - 4, meta.nextTrackId + 1);

  // Subtitle mdat is appended at the very end of the file (after 16-byte extended mdat header)
  const subPayloadOffset = bytes.length + deltaMoov + 16;
  const finalTrak = buildTx3gTrak({
    trackId: meta.nextTrackId,
    movieTimescale: meta.timescale,
    movieDuration: meta.duration,
    samples,
    totalDurationMs,
    language,
    trackName,
    width: meta.width,
    height: meta.height,
    payloadBaseOffset: subPayloadOffset,
    fontSize,
    fontName,
  });

  const rebuiltMoov = makeBox("moov", [adjustedMoovRaw.subarray(moovHeaderSize), finalTrak]);
  const beforeMoov = bytes.subarray(0, moovBox.start);
  const afterMoov = bytes.subarray(moovBox.end);

  return concatBytes([beforeMoov, rebuiltMoov, afterMoov, subMdat]);
}
