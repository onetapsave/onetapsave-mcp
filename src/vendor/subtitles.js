// Zero-dependency pure-JS subtitle parsers, bilingual cue merger, and formatters
// supporting WebVTT, SRT, ASS/SSA, TTML, and plain text.

const MAX_CUES = 100_000;

function parseTimestamp(raw) {
  const trimmed = String(raw).trim();
  const parts = trimmed.replace(",", ".").split(":");
  if (parts.length < 2 || parts.length > 3 || !/^\d+(?::\d{2}){1,2}(?:[.,]\d{1,3})?$/.test(trimmed)) {
    throw new Error(`Invalid subtitle timestamp: "${trimmed}"`);
  }
  const sec = Number(parts.at(-1));
  if (sec >= 60 || (parts.length === 3 && Number(parts[1]) >= 60)) {
    throw new Error(`Out-of-range subtitle timestamp: "${trimmed}"`);
  }
  return parts.reduce((acc, n) => acc * 60 + Number(n), 0);
}

function cleanText(raw) {
  return String(raw)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:amp|lt|gt|nbsp|quot|apos);/g, (entity) => ({
      "&amp;": "&",
      "&lt;": "<",
      "&gt;": ">",
      "&nbsp;": " ",
      "&quot;": '"',
      "&apos;": "'",
    })[entity])
    .replace(/&#(x[\da-f]+|\d+);/gi, (_, code) => {
      const cp = code[0].toLowerCase() === "x" ? parseInt(code.slice(1), 16) : Number(code);
      return cp > 0 && cp <= 1_114_111 && !(cp >= 55296 && cp <= 57343) ? String.fromCodePoint(cp) : "";
    })
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

/**
 * Parse a WebVTT document.
 * @param {string} input
 * @returns {{ cues: Array<{ start: number, end: number, text: string }>, timestampMap: { local: number, pts: number } | null }}
 */
export function parseVtt(input) {
  const text = String(input).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!/^WEBVTT(?:[ \t].*)?\n/.test(text)) {
    throw new Error("Input is not a valid WebVTT document");
  }
  const blocks = text.split(/\n\s*\n/);
  const cues = [];
  const header = blocks.shift();
  const mapSpec = header.match(/X-TIMESTAMP-MAP=(.*)/)?.[1];
  let timestampMap = null;
  if (mapSpec) {
    const local = mapSpec.match(/LOCAL:([\d:.]+)/)?.[1];
    const mpegts = Number(mapSpec.match(/MPEGTS:(\d+)/)?.[1]);
    if (!local || !Number.isSafeInteger(mpegts) || mpegts < 0 || mpegts >= 2 ** 33) {
      throw new Error("Invalid WebVTT X-TIMESTAMP-MAP header");
    }
    timestampMap = { local: parseTimestamp(local), pts: mpegts / 90_000 };
  }
  for (const block of blocks) {
    if (/^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(block) || !block.trim()) continue;
    const lines = block.split("\n");
    let timing = lines.shift();
    if (!timing.includes("-->")) timing = lines.shift() || "";
    const match = timing.match(/^(\S+)\s+-->\s+(\S+)(?:\s+.*)?$/);
    if (!match) {
      throw new Error("Invalid WebVTT cue timing line");
    }
    const start = parseTimestamp(match[1]);
    const end = parseTimestamp(match[2]);
    const body = cleanText(lines.join("\n"));
    if (!(end > start)) {
      throw new Error("WebVTT cue end time must be greater than start time");
    }
    if (body) cues.push({ start, end, text: body });
    if (cues.length > MAX_CUES) {
      throw new Error("Subtitle cue count exceeds safety limit");
    }
  }
  return { cues, timestampMap };
}

/**
 * Parse an SRT (SubRip) subtitle document.
 * @param {string} input
 * @returns {Array<{ start: number, end: number, text: string }>}
 */
export function parseSrt(input) {
  const text = String(input).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!text) throw new Error("SRT subtitle input is empty");
  const blocks = text.split(/\n\s*\n/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trimEnd()).filter(Boolean);
    if (!lines.length) continue;
    let idx = 0;
    if (!lines[0].includes("-->") && /^\d+$/.test(lines[0].trim())) idx = 1;
    const timing = lines[idx] || "";
    const match = timing.match(/^(\S+)\s+-->\s+(\S+)(?:\s+.*)?$/);
    if (!match) continue;
    const start = parseTimestamp(match[1]);
    const end = parseTimestamp(match[2]);
    const body = cleanText(lines.slice(idx + 1).join("\n"));
    if (end > start && body) {
      cues.push({ start, end, text: body });
      if (cues.length > MAX_CUES) {
        throw new Error("Subtitle cue count exceeds safety limit");
      }
    }
  }
  if (!cues.length) {
    throw new Error("No valid SRT subtitle cues found");
  }
  return cues;
}

function parseTtmlTime(raw, tickRate = 10_000_000) {
  const s = String(raw || "").trim();
  if (!s) return NaN;
  const metric = /^(\d+(?:\.\d+)?)(h|m|s|ms|f|t)$/.exec(s);
  if (metric) {
    const val = Number(metric[1]);
    const unit = metric[2];
    if (unit === "h") return val * 3600;
    if (unit === "m") return val * 60;
    if (unit === "s") return val;
    if (unit === "ms") return val / 1000;
    if (unit === "t") return val / tickRate;
    if (unit === "f") return val / 30;
  }
  const clock = /^(\d+):(\d{2}):(\d{2})(?:[.:](\d+))?$/.exec(s);
  if (clock) {
    const base = Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
    if (!clock[4]) return base;
    if (s.includes(".")) return base + Number("0." + clock[4]);
    return base + Number(clock[4]) / 30;
  }
  return NaN;
}

/**
 * Parse a TTML / DFXP XML subtitle document.
 * @param {string} xml
 * @returns {Array<{ start: number, end: number, text: string }>}
 */
export function parseTtml(xml) {
  const text = String(xml || "").replace(/^\uFEFF/, "");
  if (!/<(?:[a-z0-9_-]+:)?tt\b/i.test(text)) {
    throw new Error("Input is not a valid TTML document");
  }
  const tickMatch = /\btickRate\s*=\s*["'](\d+)["']/i.exec(text);
  const tickRate = tickMatch ? Math.max(1, Number(tickMatch[1])) : 10_000_000;
  const cues = [];
  const pRe = /<(?:[a-z0-9_-]+:)?p\b([^>]*)>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?p>/gi;
  let m;
  while ((m = pRe.exec(text))) {
    const attrs = m[1];
    const begin = /\bbegin\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    const endAttr = /\bend\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    const durAttr = /\bdur\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    const start = parseTtmlTime(begin, tickRate);
    const end = endAttr ? parseTtmlTime(endAttr, tickRate) : start + parseTtmlTime(durAttr, tickRate);
    const body = cleanText(m[2]);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && body) {
      cues.push({ start, end, text: body });
      if (cues.length > MAX_CUES) {
        throw new Error("Subtitle cue count exceeds safety limit");
      }
    }
  }
  if (!cues.length) {
    throw new Error("No valid TTML subtitle cues found");
  }
  return cues;
}

/**
 * Parse an ASS / SSA subtitle document.
 * @param {string} input
 * @returns {Array<{ start: number, end: number, text: string }>}
 */
export function parseAss(input) {
  const text = String(input || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const cues = [];
  for (const line of text.split("\n")) {
    if (!/^Dialogue:/i.test(line)) continue;
    const parts = line.slice(line.indexOf(":") + 1).split(",");
    if (parts.length < 10) continue;
    const start = parseTimestamp(parts[1].trim());
    const end = parseTimestamp(parts[2].trim());
    const rawBody = parts.slice(9).join(",")
      .replace(/\{[^}]*\}/g, "")
      .replace(/\\N|\\n/g, "\n")
      .replace(/\\h/g, " ");
    const body = cleanText(rawBody);
    if (end > start && body) {
      cues.push({ start, end, text: body });
      if (cues.length > MAX_CUES) {
        throw new Error("Subtitle cue count exceeds safety limit");
      }
    }
  }
  if (!cues.length) {
    throw new Error("No valid ASS/SSA subtitle cues found");
  }
  return cues;
}

/**
 * Auto-detect and parse WebVTT, SRT, ASS/SSA, or TTML subtitle text into cues.
 * @param {string} input
 * @param {"vtt" | "srt" | "ass" | "ttml" | ""} [hint=""]
 * @returns {Array<{ start: number, end: number, text: string }>}
 */
export function parseSubtitles(input, hint = "") {
  const text = String(input || "").replace(/^\uFEFF/, "").trim();
  if (!text) throw new Error("Subtitle input is empty");
  if (hint === "ttml") return parseTtml(text);
  if (hint === "srt") return parseSrt(text);
  if (hint === "ass") return parseAss(text);
  if (hint === "vtt" || /^WEBVTT(?:[ \t\r\n]|$)/.test(text)) return parseVtt(text).cues;
  if (/^<(?:[a-z0-9_-]+:)?tt\b/i.test(text) || /^<\?xml/i.test(text)) return parseTtml(text);
  if (/^\[Script Info\]/im.test(text) || /^Dialogue:/im.test(text)) return parseAss(text);
  return parseSrt(text);
}

/**
 * Shift all cue timestamps by offsetMs milliseconds.
 * @param {Array<{ start: number, end: number, text: string }>} cues
 * @param {number} [offsetMs=0]
 * @returns {Array<{ start: number, end: number, text: string }>}
 */
export function shiftCues(cues, offsetMs = 0) {
  const delta = Number(offsetMs) / 1000;
  if (!Number.isFinite(delta) || delta === 0) return cues.map((c) => ({ ...c }));
  const out = [];
  for (const cue of cues) {
    const start = Math.max(0, cue.start + delta);
    const end = cue.end + delta;
    if (end > start && cue.text) out.push({ start, end, text: cue.text });
  }
  return out;
}

function normalizeCueList(cues) {
  const seen = new Map();
  for (const cue of cues || []) {
    if (
      !Number.isFinite(cue.start) ||
      !Number.isFinite(cue.end) ||
      cue.end <= 0 ||
      cue.end <= cue.start ||
      cue.end > 86400 * 7 ||
      !cue.text
    ) {
      continue;
    }
    const startMs = Math.max(0, Math.round(cue.start * 1000));
    const endMs = Math.round(cue.end * 1000);
    if (endMs > startMs) {
      const text = String(cue.text).trim();
      seen.set(JSON.stringify([startMs, endMs, text]), {
        start: startMs / 1000,
        end: endMs / 1000,
        text,
      });
    }
  }
  return [...seen.values()].sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * Time-align and merge two subtitle cue tracks (e.g. English + Chinese) into
 * a single bilingual cue list.
 *
 * @param {Array<{ start: number, end: number, text: string }>} primaryCues
 * @param {Array<{ start: number, end: number, text: string }>} secondaryCues
 * @param {{ toleranceSec?: number, secondaryFirst?: boolean }} [options]
 * @returns {Array<{ start: number, end: number, text: string }>}
 */
export function mergeBilingualCues(
  primaryCues,
  secondaryCues,
  { toleranceSec = 1.2, secondaryFirst = false } = {},
) {
  const primary = normalizeCueList(primaryCues);
  const secondary = normalizeCueList(secondaryCues);
  if (!primary.length) return secondary;
  if (!secondary.length) return primary;

  const slots = primary.map((cue) => ({ ...cue, extras: [] }));
  const unmatched = [];
  const tol = Math.max(0, Number(toleranceSec) || 0);

  for (const sec of secondary) {
    let bestIdx = -1;
    let bestScore = -Infinity;
    const secMid = (sec.start + sec.end) / 2;
    for (let i = 0; i < slots.length; i++) {
      const pri = slots[i];
      if (pri.end + tol < sec.start) continue;
      if (pri.start - tol > sec.end) break;
      const overlap = Math.min(pri.end, sec.end) - Math.max(pri.start, sec.start);
      const dist = Math.abs((pri.start + pri.end) / 2 - secMid);
      const score = overlap > 0 ? 1000 + overlap - dist * 0.01 : -dist;
      if ((overlap > 0 || dist <= tol) && score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      const target = slots[bestIdx];
      if (target.text !== sec.text && !target.extras.includes(sec.text)) {
        target.extras.push(sec.text);
      }
      target.start = Math.min(target.start, sec.start);
      target.end = Math.max(target.end, sec.end);
    } else {
      unmatched.push(sec);
    }
  }

  const merged = slots.map((slot) => {
    if (!slot.extras.length) {
      return { start: slot.start, end: slot.end, text: slot.text };
    }
    const extraText = slot.extras.join("\n");
    return {
      start: slot.start,
      end: slot.end,
      text: secondaryFirst ? `${extraText}\n${slot.text}` : `${slot.text}\n${extraText}`,
    };
  });

  return [...merged, ...unmatched]
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .slice(0, MAX_CUES);
}

/**
 * Format cues as SRT, WebVTT, or plain TXT.
 * @param {Array<{ start: number, end: number, text: string }>} cues
 * @param {"srt" | "vtt" | "txt"} format
 * @returns {{ count: number, text: string }}
 */
export function formatSubtitles(cues, format = "srt") {
  if (!["srt", "vtt", "txt"].includes(format)) {
    throw new Error('Format must be "srt", "vtt", or "txt"');
  }
  const normalized = normalizeCueList(cues).map((c) => ({
    start: Math.round(c.start * 1000),
    end: Math.round(c.end * 1000),
    text: c.text,
  }));
  if (!normalized.length) {
    throw new Error("Cannot format an empty subtitle cue list");
  }
  if (normalized.length > MAX_CUES) {
    throw new Error("Subtitle cue count exceeds safety limit");
  }
  if (format === "txt") {
    return {
      count: normalized.length,
      text: "\uFEFF" + normalized.map((c) => c.text).join("\n") + "\n",
    };
  }
  const fmtTime = (ms) =>
    `${String(Math.floor(ms / 3_600_000)).padStart(2, "0")}:${String(Math.floor(ms / 60_000) % 60).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}${format === "srt" ? "," : "."}${String(ms % 1000).padStart(3, "0")}`;
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return {
    count: normalized.length,
    text: (format === "vtt" ? "WEBVTT\n\n" : "\uFEFF") +
      normalized
        .map((cue, idx) => `${format === "srt" ? `${idx + 1}\n` : ""}${fmtTime(cue.start)} --> ${fmtTime(cue.end)}\n${esc(cue.text)}`)
        .join("\n\n") + "\n",
  };
}

/**
 * Merge two cue lists and format them as SRT, WebVTT, or TXT.
 * @param {Array<{ start: number, end: number, text: string }>} primaryCues
 * @param {Array<{ start: number, end: number, text: string }>} secondaryCues
 * @param {"srt" | "vtt" | "txt"} [format="srt"]
 * @param {{ toleranceSec?: number, secondaryFirst?: boolean }} [options]
 * @returns {{ count: number, text: string }}
 */
export function formatBilingualSubtitles(primaryCues, secondaryCues, format = "srt", options = {}) {
  return formatSubtitles(mergeBilingualCues(primaryCues, secondaryCues, options), format);
}
