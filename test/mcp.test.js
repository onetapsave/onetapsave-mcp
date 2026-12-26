import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.resolve(__dirname, "../bin/onetapsave-mcp.js");

function makeBox(type, payload) {
  const out = new Uint8Array(8 + payload.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, out.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(payload, 8);
  return out;
}

function concatBytes(parts) {
  const len = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

function makeMinimalMp4() {
  const ftyp = makeBox("ftyp", new Uint8Array([
    0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x31,
  ]));
  const mvhdPayload = new Uint8Array(100);
  const mvhdDv = new DataView(mvhdPayload.buffer);
  mvhdDv.setUint32(12, 1000); // timescale
  mvhdDv.setUint32(16, 10000); // duration 10s
  mvhdDv.setUint32(20, 0x00010000); // rate
  mvhdDv.setUint16(24, 0x0100); // volume
  mvhdDv.setUint32(36, 0x00010000);
  mvhdDv.setUint32(52, 0x00010000);
  mvhdDv.setUint32(68, 0x40000000);
  mvhdDv.setUint32(96, 2); // next_track_id
  const mvhd = makeBox("mvhd", mvhdPayload);

  const tkhdPayload = new Uint8Array(84);
  const tkhdDv = new DataView(tkhdPayload.buffer);
  tkhdDv.setUint32(0, 0x00000003); // flags
  tkhdDv.setUint32(12, 1); // track_id
  tkhdDv.setUint32(20, 10000); // duration
  tkhdDv.setUint32(40, 0x00010000);
  tkhdDv.setUint32(56, 0x00010000);
  tkhdDv.setUint32(72, 0x40000000);
  tkhdDv.setUint32(76, 1280 << 16); // width
  tkhdDv.setUint32(80, 720 << 16); // height
  const tkhd = makeBox("tkhd", tkhdPayload);

  const mdhdPayload = new Uint8Array(24);
  const mdhdDv = new DataView(mdhdPayload.buffer);
  mdhdDv.setUint32(12, 1000);
  mdhdDv.setUint32(16, 10000);
  const mdhd = makeBox("mdhd", mdhdPayload);

  const hdlrPayload = new Uint8Array(25);
  hdlrPayload.set([0x76, 0x69, 0x64, 0x65], 8); // "vide"
  const hdlr = makeBox("hdlr", hdlrPayload);

  const stcoPayload = new Uint8Array(12);
  new DataView(stcoPayload.buffer).setUint32(4, 1);
  const stco = makeBox("stco", stcoPayload);
  const stbl = makeBox("stbl", stco);
  const minf = makeBox("minf", stbl);
  const mdia = makeBox("mdia", concatBytes([mdhd, hdlr, minf]));
  const trak = makeBox("trak", concatBytes([tkhd, mdia]));
  const moov = makeBox("moov", concatBytes([mvhd, trak]));
  const mdat = makeBox("mdat", new Uint8Array([0x00, 0x00, 0x00, 0x01, 0x65, 0x88, 0x84, 0x21]));
  const mp4 = concatBytes([ftyp, moov, mdat]);
  // Patch stco chunk offset to point to mdat payload
  const mdatPayloadOffset = ftyp.length + moov.length + 8;
  const stcoMarker = mp4.findIndex((_, i) => i + 4 <= mp4.length && String.fromCharCode(...mp4.subarray(i, i + 4)) === "stco");
  new DataView(mp4.buffer).setUint32(stcoMarker + 12, mdatPayloadOffset);
  return mp4;
}

function makeJpegWithExifAndGps() {
  // Build minimal valid little-endian TIFF Exif APP1 with Make="TestCam" and GPS (37.7749, -122.4194)
  const buf = new Uint8Array(256);
  const dv = new DataView(buf.buffer);
  let p = 0;
  // TIFF header (LE)
  buf[0] = 0x49; buf[1] = 0x49;
  dv.setUint16(2, 42, true);
  dv.setUint32(4, 8, true); // IFD0 offset = 8
  // IFD0: 2 entries (0x010F Make, 0x8825 GPS IFD)
  dv.setUint16(8, 2, true);
  // Entry 0: Make = "TestCam\0" at offset 64
  dv.setUint16(10, 0x010F, true); dv.setUint16(12, 2, true); dv.setUint32(14, 8, true); dv.setUint32(18, 64, true);
  // Entry 1: GPS IFD pointer = 80
  dv.setUint16(22, 0x8825, true); dv.setUint16(24, 4, true); dv.setUint32(26, 1, true); dv.setUint32(30, 80, true);
  dv.setUint32(34, 0, true);
  // Make string at 64
  const makeStr = "TestCam\0";
  for (let i = 0; i < makeStr.length; i++) buf[64 + i] = makeStr.charCodeAt(i);
  // GPS IFD at 80: 4 entries
  dv.setUint16(80, 4, true);
  // LatRef = "N\0" inline
  dv.setUint16(82, 0x0001, true); dv.setUint16(84, 2, true); dv.setUint32(86, 2, true); buf[90] = 0x4E; buf[91] = 0;
  // Lat = 3 rationals at 140
  dv.setUint16(94, 0x0002, true); dv.setUint16(96, 5, true); dv.setUint32(98, 3, true); dv.setUint32(102, 140, true);
  // LonRef = "W\0" inline
  dv.setUint16(106, 0x0003, true); dv.setUint16(108, 2, true); dv.setUint32(110, 2, true); buf[114] = 0x57; buf[115] = 0;
  // Lon = 3 rationals at 164
  dv.setUint16(118, 0x0004, true); dv.setUint16(120, 5, true); dv.setUint32(122, 3, true); dv.setUint32(126, 164, true);
  dv.setUint32(130, 0, true);
  // Lat: 37 deg, 46 min, 29.64 sec
  dv.setUint32(140, 37, true); dv.setUint32(144, 1, true);
  dv.setUint32(148, 46, true); dv.setUint32(152, 1, true);
  dv.setUint32(156, 2964, true); dv.setUint32(160, 100, true);
  // Lon: 122 deg, 25 min, 9.84 sec
  dv.setUint32(164, 122, true); dv.setUint32(168, 1, true);
  dv.setUint32(172, 25, true); dv.setUint32(176, 1, true);
  dv.setUint32(180, 984, true); dv.setUint32(184, 100, true);

  const exifHeader = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]);
  const app1Body = concatBytes([exifHeader, buf.subarray(0, 192)]);
  const app1 = new Uint8Array(4 + app1Body.length);
  app1[0] = 0xFF; app1[1] = 0xE1;
  new DataView(app1.buffer).setUint16(2, app1Body.length + 2);
  app1.set(app1Body, 4);

  const soi = new Uint8Array([0xFF, 0xD8]);
  const sosAndPixels = new Uint8Array([0xFF, 0xDA, 0x00, 0x04, 0xAA, 0xBB, 0x11, 0x22, 0xFF, 0xD9]);
  return { jpeg: concatBytes([soi, app1, sosAndPixels]), sosAndPixels };
}

function createMcpClient() {
  const child = spawn(process.execPath, [BIN], { stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  let nextId = 1;
  const pending = new Map();

  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    for (;;) {
      const idx = buf.indexOf("\n");
      if (idx === -1) break;
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    }
  });

  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), 5000);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });

  const notify = (method, params = {}) => {
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  };

  const close = () => { child.stdin.end(); child.kill(); };
  return { call, notify, close };
}

test("MCP end-to-end stdio lifecycle, all 8 tools, and 2 prompts", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ots-mcp-test-"));
  const client = createMcpClient();
  try {
    // 1. Handshake
    const init = await client.call("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test-runner", version: "1.0.0" },
    });
    assert.equal(init.result.serverInfo.name, "onetapsave-mcp");
    client.notify("notifications/initialized");
    assert.deepEqual((await client.call("ping")).result, {});

    // 2. List tools & prompts
    const listTools = await client.call("tools/list");
    assert.equal(listTools.result.tools.length, 8);
    const listPrompts = await client.call("prompts/list");
    assert.equal(listPrompts.result.prompts.length, 2);

    // 3. MP4 tx3g soft-subtitle muxing + inspection
    const inMp4 = path.join(tmpDir, "sample.mp4");
    const outMp4 = path.join(tmpDir, "sample.sub.mp4");
    const srtPath = path.join(tmpDir, "zh.srt");
    const vttPath = path.join(tmpDir, "en.vtt");
    await writeFile(inMp4, makeMinimalMp4());
    await writeFile(srtPath, "1\n00:00:01,000 --> 00:00:03,000\n你好，一键存\n\n2\n00:00:04,000 --> 00:00:06,500\n零转码封装字幕\n");
    await writeFile(vttPath, "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello OneTap Save\n\n00:00:04.000 --> 00:00:06.500\nZero-reencode muxing\n");

    const muxRes = await client.call("tools/call", {
      name: "mp4_embed_subtitles",
      arguments: {
        inputMp4Path: inMp4,
        outputMp4Path: outMp4,
        subtitlePath: srtPath,
        secondarySubtitlePath: vttPath,
        language: "zh",
        trackName: "中英双语",
      },
    });
    assert.equal(muxRes.result.isError, undefined);
    const muxJson = JSON.parse(muxRes.result.content[0].text);
    assert.equal(muxJson.ok, true);
    assert.equal(muxJson.cuesEmbedded, 2);

    const inspectRes = await client.call("tools/call", {
      name: "mp4_inspect",
      arguments: { mp4Path: outMp4 },
    });
    const inspectJson = JSON.parse(inspectRes.result.content[0].text);
    assert.equal(inspectJson.hasSubtitleTrack, true);
    assert.equal(inspectJson.faststart, true);
    assert.ok(inspectJson.tracks.some((t) => t.handler === "sbtl" && t.language === "zho"));

    // 4. Subtitle bilingual convert & shift
    const convRes = await client.call("tools/call", {
      name: "subtitle_convert_and_merge",
      arguments: { subtitlePath: srtPath, secondarySubtitlePath: vttPath, format: "vtt", offsetMs: 500 },
    });
    const convJson = JSON.parse(convRes.result.content[0].text);
    assert.equal(convJson.bilingual, true);
    assert.ok(convJson.text.includes("00:00:01.500"));
    assert.ok(convJson.text.includes("你好，一键存\nHello OneTap Save"));

    // 5. Subtitle -> Obsidian Markdown & Viral Breakdown Prompt + MCP prompt get
    const mdRes = await client.call("tools/call", {
      name: "subtitle_to_markdown",
      arguments: { subtitlePath: srtPath, mode: "viral_breakdown_prompt", language: "zh-CN", title: "爆款案例" },
    });
    const mdJson = JSON.parse(mdRes.result.content[0].text);
    assert.ok(mdJson.text.includes("7 维度爆款拆解报告"));
    assert.ok(mdJson.text.includes("**[00:01]**"));

    const promptGet = await client.call("prompts/get", {
      name: "summarize-subtitles",
      arguments: { subtitlePath: srtPath, language: "en" },
    });
    assert.ok(promptGet.result.messages[0].content.text.includes("mermaid mindmap"));

    // 6. JPEG EXIF/GPS inspection + lossless binary strip
    const { jpeg, sosAndPixels } = makeJpegWithExifAndGps();
    const inJpg = path.join(tmpDir, "gps.jpg");
    const outJpg = path.join(tmpDir, "clean.jpg");
    await writeFile(inJpg, jpeg);

    const exifBefore = JSON.parse((await client.call("tools/call", {
      name: "jpeg_inspect_exif",
      arguments: { imagePath: inJpg },
    })).result.content[0].text);
    assert.equal(exifBefore.hasGps, true);
    assert.equal(exifBefore.tags.make, "TestCam");
    assert.ok(Math.abs(exifBefore.gps.latitude - 37.7749) < 0.001);
    assert.ok(Math.abs(exifBefore.gps.longitude - (-122.4194)) < 0.001);

    const stripJson = JSON.parse((await client.call("tools/call", {
      name: "jpeg_strip_exif",
      arguments: { inputPath: inJpg, outputPath: outJpg },
    })).result.content[0].text);
    assert.equal(stripJson.removedSegments, 1);

    const exifAfter = JSON.parse((await client.call("tools/call", {
      name: "jpeg_inspect_exif",
      arguments: { imagePath: outJpg },
    })).result.content[0].text);
    assert.equal(exifAfter.hasMetadata, false);
    assert.equal(exifAfter.hasGps, false);
    const cleanedBytes = new Uint8Array(await readFile(outJpg));
    assert.deepEqual(cleanedBytes.subarray(2), sosAndPixels); // exact pixel scan preserved

    // 7. HTML -> Markdown
    const htmlJson = JSON.parse((await client.call("tools/call", {
      name: "html_to_markdown",
      arguments: {
        html: "<h1>Title</h1><p>Hello <strong>World</strong> <a href=\"https://onetapsave.com\">Site</a></p>",
        frontmatter: true,
        title: "Doc",
      },
    })).result.content[0].text);
    assert.ok(htmlJson.markdown.includes("title: \"Doc\""));
    assert.ok(htmlJson.markdown.includes("[Site](https://onetapsave.com)"));

    // 8. Social Media Markdown Formatter (WeChat footnotes + X Thread split)
    const wxJson = JSON.parse((await client.call("tools/call", {
      name: "social_format_markdown",
      arguments: {
        markdown: "# 标题\n\n访问 [一键存](https://onetapsave.com) 体验。",
        platform: "wechat",
      },
    })).result.content[0].text);
    assert.equal(wxJson.footnotesCount, 1);
    assert.ok(wxJson.output.includes("[1] https://onetapsave.com"));

    const xJson = JSON.parse((await client.call("tools/call", {
      name: "social_format_markdown",
      arguments: {
        markdown: "# Thread\n\n" + Array.from({ length: 6 }, (_, i) => `Paragraph ${i + 1}: ` + "x".repeat(90)).join("\n\n"),
        platform: "x",
      },
    })).result.content[0].text);
    assert.ok(xJson.postCount >= 2);
    assert.ok(xJson.posts[0].includes("(1/"));
  } finally {
    client.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});
