import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { embedTx3gSubtitles, mp4Boxes } from "../vendor/mp4-tx3g.js";
import {
  formatSubtitles,
  mergeBilingualCues,
  parseSubtitles,
  shiftCues,
} from "../vendor/subtitles.js";
import { inspectJpegExif, stripJpegExif } from "./exif.js";
import {
  buildAiSummaryPrompt,
  buildViralBreakdownPrompt,
  cuesToMarkdownTranscript,
  formatSocialMarkdown,
  htmlToMarkdown,
} from "./markdown.js";

async function loadSubtitleInput(rawText, filePath, hint = "") {
  let content = typeof rawText === "string" && rawText.trim() ? rawText : "";
  if (!content && filePath) {
    content = await readFile(path.resolve(filePath), "utf8");
  }
  if (!content.trim()) {
    throw new Error("Provide either subtitle text or a local subtitle file path");
  }
  return parseSubtitles(content, hint);
}

function inspectMp4Buffer(bytes) {
  const top = mp4Boxes(bytes);
  const topTypes = top.map((b) => ({ type: b.type, size: b.end - b.start, offset: b.start }));
  const moovIdx = top.findIndex((b) => b.type === "moov");
  const mdatIdx = top.findIndex((b) => b.type === "mdat");
  const faststart = moovIdx !== -1 && (mdatIdx === -1 || moovIdx < mdatIdx);
  const isFragmented = top.some((b) => b.type === "moof");

  const tracks = [];
  if (moovIdx !== -1) {
    const moov = top[moovIdx];
    const moovChildren = mp4Boxes(bytes, moov.data, moov.end);
    for (const child of moovChildren) {
      if (child.type !== "trak") continue;
      const trakChildren = mp4Boxes(bytes, child.data, child.end);
      const mdia = trakChildren.find((b) => b.type === "mdia");
      let handler = "";
      let language = "";
      if (mdia) {
        const mdiaChildren = mp4Boxes(bytes, mdia.data, mdia.end);
        const hdlr = mdiaChildren.find((b) => b.type === "hdlr");
        if (hdlr && hdlr.data + 12 <= bytes.length) {
          handler = String.fromCharCode(...bytes.subarray(hdlr.data + 8, hdlr.data + 12));
        }
        const mdhd = mdiaChildren.find((b) => b.type === "mdhd");
        if (mdhd && mdhd.data + 24 <= bytes.length) {
          const ver = bytes[mdhd.data];
          const langOff = mdhd.data + (ver === 1 ? 32 : 20);
          if (langOff + 2 <= bytes.length) {
            const packed = (bytes[langOff] << 8) | bytes[langOff + 1];
            const c1 = ((packed >> 10) & 31) + 96;
            const c2 = ((packed >> 5) & 31) + 96;
            const c3 = (packed & 31) + 96;
            if (c1 >= 97 && c1 <= 122 && c2 >= 97 && c2 <= 122 && c3 >= 97 && c3 <= 122) {
              language = String.fromCharCode(c1, c2, c3);
            }
          }
        }
      }
      tracks.push({ handler: handler || "unknown", language: language || "und" });
    }
  }

  return {
    bytes: bytes.length,
    faststart,
    isFragmented,
    trackCount: tracks.length,
    tracks,
    hasSubtitleTrack: tracks.some((t) => t.handler === "sbtl" || t.handler === "text"),
    topLevelBoxes: topTypes,
  };
}

export const TOOLS = [
  {
    name: "mp4_embed_subtitles",
    description:
      "Embed SRT/WebVTT/ASS/TTML soft subtitles (tx3g / mov_text) directly into a local MP4 file with zero video re-encoding and NO FFmpeg required. Supports progressive MP4 (+faststart preserved), fragmented fMP4, optional bilingual merging of 2 subtitle tracks, and chained multi-language subtitle tracks.",
    inputSchema: {
      type: "object",
      properties: {
        inputMp4Path: { type: "string", description: "Absolute or relative path to the input .mp4 file" },
        outputMp4Path: { type: "string", description: "Output .mp4 path (defaults to <input>.subtitled.mp4)" },
        subtitlePath: { type: "string", description: "Path to primary subtitle file (.srt, .vtt, .ass, .ttml)" },
        subtitleText: { type: "string", description: "Raw subtitle text (alternative to subtitlePath)" },
        secondarySubtitlePath: { type: "string", description: "Optional second subtitle file for automatic bilingual merge" },
        secondarySubtitleText: { type: "string", description: "Optional second raw subtitle text for bilingual merge" },
        language: { type: "string", description: "ISO-639 / BCP-47 language tag (e.g. 'en', 'zh', 'ja', 'es')", default: "und" },
        trackName: { type: "string", description: "Display name of the embedded subtitle track (e.g. 'English', '中英双语')" },
        offsetMs: { type: "number", description: "Optional timestamp shift in milliseconds (positive or negative)", default: 0 },
        defaultTrack: { type: "boolean", description: "Mark embedded track as default/enabled in players", default: true },
      },
      required: ["inputMp4Path"],
    },
    handler: async (args) => {
      const inPath = path.resolve(args.inputMp4Path);
      const outPath = args.outputMp4Path
        ? path.resolve(args.outputMp4Path)
        : inPath.replace(/\.mp4$/i, "") + ".subtitled.mp4";
      let cues = await loadSubtitleInput(args.subtitleText, args.subtitlePath);
      if (args.secondarySubtitlePath || args.secondarySubtitleText) {
        const sec = await loadSubtitleInput(args.secondarySubtitleText, args.secondarySubtitlePath);
        cues = mergeBilingualCues(cues, sec);
      }
      if (Number(args.offsetMs)) {
        cues = shiftCues(cues, Number(args.offsetMs));
      }
      const mp4Bytes = new Uint8Array(await readFile(inPath));
      const muxed = embedTx3gSubtitles(mp4Bytes, cues, {
        language: args.language || "und",
        name: args.trackName || (args.language ? `${args.language} Subtitles` : "Subtitles"),
        defaultTrack: args.defaultTrack !== false,
      });
      await writeFile(outPath, muxed);
      return {
        ok: true,
        inputMp4Path: inPath,
        outputMp4Path: outPath,
        cuesEmbedded: cues.length,
        inputBytes: mp4Bytes.length,
        outputBytes: muxed.length,
        addedBytes: muxed.length - mp4Bytes.length,
        language: args.language || "und",
        note: "Zero-reencode ISO BMFF tx3g muxing complete (no FFmpeg used).",
      };
    },
  },
  {
    name: "mp4_inspect",
    description:
      "Inspect the ISO BMFF box structure of a local MP4 file: +faststart status, progressive vs fragmented fMP4, all video/audio/subtitle (sbtl/tx3g) tracks and their language codes.",
    inputSchema: {
      type: "object",
      properties: {
        mp4Path: { type: "string", description: "Path to local .mp4 file" },
      },
      required: ["mp4Path"],
    },
    handler: async (args) => {
      const fullPath = path.resolve(args.mp4Path);
      const bytes = new Uint8Array(await readFile(fullPath));
      return { mp4Path: fullPath, ...inspectMp4Buffer(bytes) };
    },
  },
  {
    name: "subtitle_convert_and_merge",
    description:
      "Convert SRT / WebVTT / ASS / TTML subtitles, shift timestamps by offsetMs, optionally merge two languages into a synchronized bilingual subtitle file, and write or return SRT / VTT / TXT.",
    inputSchema: {
      type: "object",
      properties: {
        subtitlePath: { type: "string", description: "Path to primary subtitle file" },
        subtitleText: { type: "string", description: "Primary raw subtitle content" },
        secondarySubtitlePath: { type: "string", description: "Optional second language subtitle file for bilingual merge" },
        secondarySubtitleText: { type: "string", description: "Optional second language raw subtitle text" },
        format: { type: "string", enum: ["srt", "vtt", "txt"], default: "srt" },
        offsetMs: { type: "number", description: "Shift all timestamps by milliseconds", default: 0 },
        secondaryFirst: { type: "boolean", description: "Place secondary language above primary in bilingual lines", default: false },
        outputPath: { type: "string", description: "Optional output file path to write the result" },
      },
    },
    handler: async (args) => {
      let cues = await loadSubtitleInput(args.subtitleText, args.subtitlePath);
      let bilingual = false;
      if (args.secondarySubtitlePath || args.secondarySubtitleText) {
        const sec = await loadSubtitleInput(args.secondarySubtitleText, args.secondarySubtitlePath);
        cues = mergeBilingualCues(cues, sec, { secondaryFirst: Boolean(args.secondaryFirst) });
        bilingual = true;
      }
      if (Number(args.offsetMs)) {
        cues = shiftCues(cues, Number(args.offsetMs));
      }
      const fmt = ["srt", "vtt", "txt"].includes(args.format) ? args.format : "srt";
      const out = formatSubtitles(cues, fmt);
      let writtenTo = null;
      if (args.outputPath) {
        writtenTo = path.resolve(args.outputPath);
        await writeFile(writtenTo, out.text, "utf8");
      }
      return {
        format: fmt,
        cueCount: out.count,
        bilingual,
        outputPath: writtenTo,
        text: writtenTo ? out.text.slice(0, 2000) : out.text,
        truncatedPreview: Boolean(writtenTo && out.text.length > 2000),
      };
    },
  },
  {
    name: "subtitle_to_markdown",
    description:
      "Turn any SRT / WebVTT / ASS / TTML subtitle file or text into Obsidian/Notion-ready Markdown with YAML frontmatter and [MM:SS] timestamps, OR generate a structured AI Summary + Mermaid Mindmap prompt or 7-Part Viral Breakdown prompt.",
    inputSchema: {
      type: "object",
      properties: {
        subtitlePath: { type: "string", description: "Path to subtitle file" },
        subtitleText: { type: "string", description: "Raw subtitle content" },
        mode: { type: "string", enum: ["markdown", "summary_prompt", "viral_breakdown_prompt"], default: "markdown" },
        title: { type: "string", description: "Video title" },
        sourceUrl: { type: "string", description: "Optional original video URL" },
        language: { type: "string", description: "Prompt language: 'en' or 'zh-CN'", default: "en" },
        outputPath: { type: "string", description: "Optional .md file path to save the output" },
      },
    },
    handler: async (args) => {
      const cues = await loadSubtitleInput(args.subtitleText, args.subtitlePath);
      const mode = args.mode || "markdown";
      const meta = {
        title: args.title || (args.subtitlePath ? path.basename(args.subtitlePath, path.extname(args.subtitlePath)) : ""),
        sourceUrl: args.sourceUrl || "",
        language: args.language || "en",
      };
      const text =
        mode === "summary_prompt"
          ? buildAiSummaryPrompt(cues, meta)
          : mode === "viral_breakdown_prompt"
            ? buildViralBreakdownPrompt(cues, meta)
            : cuesToMarkdownTranscript(cues, { ...meta, frontmatter: true });
      let writtenTo = null;
      if (args.outputPath) {
        writtenTo = path.resolve(args.outputPath);
        await writeFile(writtenTo, text, "utf8");
      }
      return {
        mode,
        cueCount: cues.length,
        outputPath: writtenTo,
        text,
      };
    },
  },
  {
    name: "jpeg_inspect_exif",
    description:
      "Inspect hidden EXIF camera tags (make, model, lens, timestamp, software) and exact GPS latitude/longitude coordinates inside a local JPEG image.",
    inputSchema: {
      type: "object",
      properties: {
        imagePath: { type: "string", description: "Path to local .jpg / .jpeg image" },
      },
      required: ["imagePath"],
    },
    handler: async (args) => {
      const fullPath = path.resolve(args.imagePath);
      const bytes = new Uint8Array(await readFile(fullPath));
      return { imagePath: fullPath, ...inspectJpegExif(bytes) };
    },
  },
  {
    name: "jpeg_strip_exif",
    description:
      "Losslessly remove ALL EXIF, GPS location, XMP, IPTC, and comment metadata segments from a local JPEG image at the binary segment level — zero pixel re-encoding and zero quality loss.",
    inputSchema: {
      type: "object",
      properties: {
        inputPath: { type: "string", description: "Path to source .jpg / .jpeg image" },
        outputPath: { type: "string", description: "Output path (defaults to <input>.clean.jpg)" },
        keepIccProfile: { type: "boolean", description: "Preserve ICC color profile (APP2)", default: true },
      },
      required: ["inputPath"],
    },
    handler: async (args) => {
      const inPath = path.resolve(args.inputPath);
      const outPath = args.outputPath
        ? path.resolve(args.outputPath)
        : inPath.replace(/\.jpe?g$/i, "") + ".clean.jpg";
      const bytes = new Uint8Array(await readFile(inPath));
      const res = stripJpegExif(bytes, { keepIccProfile: args.keepIccProfile !== false });
      await writeFile(outPath, res.bytes);
      return {
        ok: true,
        inputPath: inPath,
        outputPath: outPath,
        originalBytes: res.originalBytes,
        cleanedBytes: res.cleanedBytes,
        removedSegments: res.removedSegments,
        removedBytes: res.removedBytes,
      };
    },
  },
  {
    name: "html_to_markdown",
    description:
      "Convert raw HTML or a local .html file into clean GitHub-Flavored Markdown (preserving headings, tables, code blocks, blockquotes, links, images, and optional YAML frontmatter).",
    inputSchema: {
      type: "object",
      properties: {
        html: { type: "string", description: "Raw HTML string" },
        htmlPath: { type: "string", description: "Local .html file path (alternative to html)" },
        title: { type: "string", description: "Optional title override for YAML frontmatter" },
        sourceUrl: { type: "string", description: "Optional source URL for YAML frontmatter" },
        frontmatter: { type: "boolean", description: "Include Obsidian/Notion YAML frontmatter", default: false },
        keepImages: { type: "boolean", default: true },
        keepLinks: { type: "boolean", default: true },
        outputPath: { type: "string", description: "Optional .md output file path" },
      },
    },
    handler: async (args) => {
      let raw = typeof args.html === "string" && args.html.trim() ? args.html : "";
      if (!raw && args.htmlPath) {
        raw = await readFile(path.resolve(args.htmlPath), "utf8");
      }
      if (!raw.trim()) throw new Error("Provide either html or htmlPath");
      const md = htmlToMarkdown(raw, {
        title: args.title || "",
        sourceUrl: args.sourceUrl || "",
        frontmatter: Boolean(args.frontmatter),
        keepImages: args.keepImages !== false,
        keepLinks: args.keepLinks !== false,
      });
      let writtenTo = null;
      if (args.outputPath) {
        writtenTo = path.resolve(args.outputPath);
        await writeFile(writtenTo, md, "utf8");
      }
      return { outputPath: writtenTo, markdown: md };
    },
  },
  {
    name: "social_format_markdown",
    description:
      "Format Markdown locally for 6 social platforms: WeChat Official Account (inline CSS + automatic link-to-footnote numbering), X/Twitter (auto-split 280-weighted-char threads), Threads (500-char split), LinkedIn (Unicode bold + 210-char fold preview), Xiaohongshu (emoji sections + 1000-char check), or Zhihu.",
    inputSchema: {
      type: "object",
      properties: {
        markdown: { type: "string", description: "Markdown source text" },
        markdownPath: { type: "string", description: "Local .md file path (alternative to markdown)" },
        platform: {
          type: "string",
          enum: ["wechat", "x", "threads", "linkedin", "xhs", "zhihu"],
          default: "wechat",
        },
        accentColor: { type: "string", description: "Hex accent color for WeChat/Zhihu inline CSS", default: "#2563eb" },
        footnotes: { type: "boolean", description: "Convert WeChat external links to bottom footnotes", default: true },
        outputPath: { type: "string", description: "Optional output path to save formatted HTML/text" },
      },
    },
    handler: async (args) => {
      let md = typeof args.markdown === "string" && args.markdown.trim() ? args.markdown : "";
      if (!md && args.markdownPath) {
        md = await readFile(path.resolve(args.markdownPath), "utf8");
      }
      if (!md.trim()) throw new Error("Provide either markdown or markdownPath");
      const res = formatSocialMarkdown(md, {
        platform: args.platform || "wechat",
        accent: args.accentColor || "#2563eb",
        footnotes: args.footnotes !== false,
      });
      let writtenTo = null;
      if (args.outputPath) {
        writtenTo = path.resolve(args.outputPath);
        await writeFile(writtenTo, res.output, "utf8");
      }
      return { ...res, outputPath: writtenTo };
    },
  },
];

export const PROMPTS = [
  {
    name: "summarize-subtitles",
    description: "Summarize a local subtitle file into Obsidian/Notion Markdown with timestamps and a Mermaid mind map.",
    arguments: [
      { name: "subtitlePath", description: "Path to local .srt / .vtt / .ass / .ttml file", required: true },
      { name: "language", description: "Output language: 'en' or 'zh-CN'", required: false },
    ],
    get: async (args = {}) => {
      const cues = await loadSubtitleInput("", args.subtitlePath);
      const text = buildAiSummaryPrompt(cues, {
        title: args.subtitlePath ? path.basename(args.subtitlePath) : "",
        language: args.language || "en",
      });
      return {
        description: "Structured timestamped summary + Mermaid mindmap prompt",
        messages: [{ role: "user", content: { type: "text", text } }],
      };
    },
  },
  {
    name: "viral-breakdown",
    description: "Generate a 7-part Viral Video Breakdown (hook, pacing, drivers, formula, 60s script) from a local subtitle file.",
    arguments: [
      { name: "subtitlePath", description: "Path to local .srt / .vtt / .ass / .ttml file", required: true },
      { name: "language", description: "Output language: 'en' or 'zh-CN'", required: false },
    ],
    get: async (args = {}) => {
      const cues = await loadSubtitleInput("", args.subtitlePath);
      const text = buildViralBreakdownPrompt(cues, {
        title: args.subtitlePath ? path.basename(args.subtitlePath) : "",
        language: args.language || "en",
      });
      return {
        description: "7-part viral breakdown report prompt",
        messages: [{ role: "user", content: { type: "text", text } }],
      };
    },
  },
];
