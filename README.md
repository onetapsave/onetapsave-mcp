# `onetapsave-mcp`

[![CI](https://github.com/onetapsave/onetapsave-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/onetapsave/onetapsave-mcp/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/onetapsave-mcp.svg)](https://www.npmjs.com/package/onetapsave-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Dependencies: 0](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./package.json)

**Zero-dependency, 100% local Model Context Protocol (MCP) server & Agent Skill for Claude Code, Cursor, OpenAI Codex, Windsurf, and Claude Desktop.**

Built on top of [`mp4-tx3g-muxer`](https://github.com/onetapsave/mp4-tx3g-muxer) and [OneTap Save (一键存)](https://onetapsave.com) local tools — **no FFmpeg, no Python, no WASM, no API keys, no account, and 0 KB uploaded to any server.**

- **Cold start < 20 ms** (`dependencies: {}`, pure Node.js `>=18` ESM)
- **Zero-reencode MP4 `tx3g` / `mov_text` soft-subtitle muxing** (progressive MP4 `+faststart` & fragmented fMP4)
- **Bilingual subtitle conversion & merging** (`SRT`, `WebVTT`, `ASS/SSA`, `TTML` + timestamp shifting)
- **Obsidian / Notion Markdown transcripts** + built-in **AI Summary (Mermaid Mindmap)** & **7-Part Viral Breakdown** MCP prompts
- **Lossless JPEG EXIF / GPS privacy inspector & binary scrubber** (zero pixel recompression)
- **HTML-to-Markdown** + **Social Media Markdown Formatter** (WeChat MP inline CSS + auto footnotes, X/Twitter auto-split threads, Threads, LinkedIn fold preview, Xiaohongshu, Zhihu)
- **Bundled `SKILL.md`** for AI coding agents to auto-discover and chain these local workflows

---

## Quick Start (Zero Config)

### Claude Code
```bash
claude mcp add onetapsave -- npx -y onetapsave-mcp
```

### Cursor (`~/.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "onetapsave": {
      "command": "npx",
      "args": ["-y", "onetapsave-mcp"]
    }
  }
}
```

### OpenAI Codex (`~/.codex/config.toml`)
```toml
[mcp_servers.onetapsave]
command = "npx"
args = ["-y", "onetapsave-mcp"]
```

### Claude Desktop / Windsurf (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "onetapsave": {
      "command": "npx",
      "args": ["-y", "onetapsave-mcp"]
    }
  }
}
```

### Agent Skill (`SKILL.md`)
This repository ships a ready-to-use [`SKILL.md`](./SKILL.md) (`onetapsave-local`) describing when and how AI agents should chain the 8 local tools and 2 prompts. Copy `SKILL.md` into your agent's skills directory (for example `.claude/skills/onetapsave-local/SKILL.md` or `~/.codex/skills/onetapsave-local/SKILL.md`).

---

## Included Tools (8)

| Tool | What it does (100% Local) |
| :--- | :--- |
| `mp4_embed_subtitles` | Embed SRT/VTT/ASS/TTML soft subtitles (`tx3g` / `mov_text`) directly into an `.mp4` with **zero re-encoding and no FFmpeg**. Supports optional bilingual merging and chained multi-language tracks. |
| `mp4_inspect` | Inspect ISO BMFF box layout, `+faststart` status, progressive vs. fMP4, and all video/audio/subtitle (`sbtl`) tracks & language codes. |
| `subtitle_convert_and_merge` | Parse SRT/VTT/ASS/TTML, shift timestamps (`offsetMs`), merge two languages into bilingual cues, and export SRT/VTT/TXT. |
| `subtitle_to_markdown` | Convert subtitles into Obsidian/Notion YAML Markdown with `[MM:SS]` timestamps, or generate an AI Summary + Mermaid Mindmap / 7-Part Viral Breakdown prompt. |
| `jpeg_inspect_exif` | Read camera make/model, capture timestamps, software, and exact GPS latitude/longitude coordinates from a local JPEG. |
| `jpeg_strip_exif` | Losslessly remove all EXIF, GPS, XMP, IPTC, and COM metadata segments from a JPEG without re-compressing pixels (preserves ICC profile by default). |
| `html_to_markdown` | Convert raw HTML or a local `.html` file to clean GitHub-Flavored Markdown (tables, code blocks, links, images, optional YAML frontmatter). |
| `social_format_markdown` | Format Markdown for **WeChat MP** (inline CSS + numbered link footnotes), **X/Twitter** (280-char `(1/N)` thread split), **Threads** (500-char split), **LinkedIn** (Unicode bold + 210-char fold preview), **Xiaohongshu**, or **Zhihu**. |

## Included MCP Prompts (2)
- `summarize-subtitles` — Turn any local `.srt`/`.vtt`/`.ass`/`.ttml` file into a timestamped summary + Mermaid mind map.
- `viral-breakdown` — Produce a 7-part viral content breakdown (0–3s hook, pacing beats, drivers, formula, 60s shooting brief) from a local subtitle file.

---

## Example Prompts to Try in Claude Code / Cursor / Codex

- *"Embed `en.srt` and `zh.vtt` as a bilingual soft-subtitle track into `demo.mp4` without FFmpeg."*
- *"Inspect `photo.jpg` for GPS coordinates and save a lossless privacy-cleaned copy."*
- *"Convert `talk.srt` to an Obsidian Markdown transcript and run a 7-part viral breakdown."*
- *"Format `article.md` for WeChat Official Account with numbered reference footnotes, and also split it into an X/Twitter thread."*

---

## Optional: URL & Subtitle Extraction (Desktop / Cloud MCP)

`onetapsave-mcp` stays **100% offline, open-source (MIT), and zero-upload**. If your agent workflow also needs to archive publicly accessible web media or extract public video transcripts before running the local tools above:

- **OneTap Save Desktop (Local, $0 Cloud Cost)**: Built-in local MCP server for managing your local media library and authorized archiving directly on your machine — [onetapsave.com](https://onetapsave.com).
- **OneTap Save Hosted MCP / OpenAPI**: Optional pay-as-you-go Streamable HTTP MCP endpoint for public metadata and subtitle extraction — [Platform Docs](https://onetapsave.com/platform/docs.html).

> **Compliance Notice:** OneTap Save tools are intended for personal, authorized, and publicly accessible content workflows only. They do not bypass DRM, paywalls, or private access controls.

---

## 中文简介

`onetapsave-mcp` 是由 **[一键存（OneTap Save）](https://onetapsave.com/zh/)** 开源的 **零依赖、纯本地 MCP Server 与 Agent Skill**，基于自研开源库 [`mp4-tx3g-muxer`](https://github.com/onetapsave/mp4-tx3g-muxer) 构建：

- **免安装 FFmpeg / Python / WASM，免注册、免 API Key、0 KB 上传**；
- 一条命令接入 **Claude Code / Cursor / Codex / Windsurf**：`claude mcp add onetapsave -- npx -y onetapsave-mcp`；
- 内置 **8 个本地工具 + 2 个 MCP Prompt + `SKILL.md`**：零转码 MP4 `tx3g` 软字幕封装、双语字幕合并与时间轴平移、Obsidian/Notion 带时间戳文稿与 7 维爆款拆解、照片 EXIF/GPS 查验与无损抹除、HTML 转 Markdown、以及微信公众号/小红书/知乎/X 推文串本地排版；
- **可选扩展（公开网页归档与字幕提取）**：如果工作流还需要直接从公开网页链接提取素材或字幕，可搭配 **[一键存桌面端](https://onetapsave.com/zh/)**（内置本机 MCP，$0 云端费用）或 **[Hosted MCP / OpenAPI](https://onetapsave.com/platform/docs.html)**（仅面向个人、授权及公开可访问内容，不绕过 DRM 或付费墙）。

## Related Projects by OneTap Save
- **Browser Extension (Chrome / Edge / Firefox) & Desktop App**: [onetapsave.com](https://onetapsave.com)
- **Android App (25 Pure-Local Offline Tools)**: [Google Play](https://play.google.com/store/apps/details?id=com.onetapsave.tools) · [Website APK](https://onetapsave.com/android/)
- **25+ Free Zero-Upload Web Tools & 15-in-1 Offline PDF Suite**: [onetapsave.com/tools/](https://onetapsave.com/tools/) · [onetapsave.com/pdf/](https://onetapsave.com/pdf/)
- **Pure-JS MP4 Soft-Subtitle Muxer (`mp4-tx3g-muxer`)**: [github.com/onetapsave/mp4-tx3g-muxer](https://github.com/onetapsave/mp4-tx3g-muxer) · [npm](https://www.npmjs.com/package/mp4-tx3g-muxer)

## Development

```bash
npm test
node ./bin/onetapsave-mcp.js --list-tools
npm pack --dry-run
```

## License

MIT © [OneTap Save](https://onetapsave.com)
