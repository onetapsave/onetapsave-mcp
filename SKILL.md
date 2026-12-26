---
name: onetapsave-local
description: Zero-dependency, 100% local media, subtitle, EXIF privacy, and publishing workflows via the onetapsave-mcp server. Use when embedding SRT/VTT/ASS/TTML soft subtitles into MP4 without FFmpeg, inspecting MP4 boxes/tracks, merging or shifting bilingual subtitles, converting subtitles to Obsidian/Notion Markdown or viral video breakdowns, inspecting or losslessly stripping JPEG EXIF/GPS metadata, converting HTML to Markdown, or formatting Markdown for WeChat MP, X/Twitter threads, Threads, LinkedIn, Xiaohongshu, or Zhihu.
---

# OneTap Save Local Media & Publishing Skill

Use this skill whenever the user wants fast, 100% local, zero-upload media or content processing through the `onetapsave-mcp` MCP server.

## Prerequisites

Ensure the `onetapsave` MCP server is registered in the client (zero dependencies, pure Node.js `>=18`):

```bash
claude mcp add onetapsave -- npx -y onetapsave-mcp
```

Or in `mcp.json`:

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

## Tool Selection Guide

| User Goal | MCP Tool / Prompt | Key Parameters |
| :--- | :--- | :--- |
| Embed soft subtitles into `.mp4` (no FFmpeg, zero re-encoding) | `mp4_embed_subtitles` | `inputMp4Path`, `subtitlePath` (or `subtitleText`), optional `secondarySubtitlePath`, `language`, `trackName`, `offsetMs` |
| Inspect MP4 `+faststart`, fMP4 status, or tracks | `mp4_inspect` | `mp4Path` |
| Convert SRT/VTT/ASS/TTML, shift timing, or merge bilingual cues | `subtitle_convert_and_merge` | `subtitlePath`, optional `secondarySubtitlePath`, `format` (`srt`/`vtt`/`txt`), `offsetMs`, `outputPath` |
| Turn subtitles into Obsidian/Notion transcript or summary/viral prompt | `subtitle_to_markdown` | `subtitlePath`, `mode` (`markdown` / `summary_prompt` / `viral_breakdown_prompt`), `title`, `language`, `outputPath` |
| Generate timestamped summary + Mermaid mindmap from subtitles | Prompt `summarize-subtitles` | `subtitlePath`, `language` (`en` / `zh-CN`) |
| Run 7-part viral content breakdown from subtitles | Prompt `viral-breakdown` | `subtitlePath`, `language` (`en` / `zh-CN`) |
| Check JPEG camera tags & GPS coordinates | `jpeg_inspect_exif` | `imagePath` |
| Losslessly remove JPEG EXIF/GPS/XMP/IPTC without recompression | `jpeg_strip_exif` | `inputPath`, `outputPath`, `keepIccProfile` (default `true`) |
| Convert raw HTML or local `.html` file to GFM Markdown | `html_to_markdown` | `html` or `htmlPath`, `frontmatter`, `title`, `sourceUrl`, `outputPath` |
| Format Markdown for WeChat, X, Threads, LinkedIn, Xiaohongshu, or Zhihu | `social_format_markdown` | `markdown` or `markdownPath`, `platform` (`wechat`/`x`/`threads`/`linkedin`/`xhs`/`zhihu`), `accentColor`, `footnotes` |

## Recommended Workflows

### 1. Bilingual Soft-Subtitle MP4 Muxing (Zero FFmpeg)
1. Call `mp4_inspect` first if you need to check existing subtitle tracks or `+faststart` layout.
2. Call `mp4_embed_subtitles` with `subtitlePath` + `secondarySubtitlePath` to merge and mux directly into `tx3g` / `mov_text` without re-encoding video.
3. Call `mp4_inspect` on the output path to verify the new `sbtl` track and language tag.

### 2. Photo Privacy Scrubbing Before Publishing
1. Call `jpeg_inspect_exif` to report whether GPS coordinates or camera identifiers are present.
2. Call `jpeg_strip_exif` (preserving ICC color profile by default) to write a lossless cleaned copy.
3. Re-run `jpeg_inspect_exif` on the cleaned file to confirm `hasGps: false` and `hasMetadata: false`.

### 3. Subtitle-to-Knowledge & Cross-Platform Publishing
1. Run `subtitle_to_markdown` with `mode: "markdown"` to save an Obsidian/Notion transcript, or `mode: "summary_prompt"` / `"viral_breakdown_prompt"` for structured analysis.
2. Once the user approves the final Markdown article, call `social_format_markdown` for each target platform (`wechat` for inline CSS + numbered footnotes, `x` for 280-char threaded posts, `linkedin` for fold preview, `xhs` / `zhihu` for CN platforms).

## Privacy & Compliance Boundaries
- All 8 tools execute 100% locally on disk with **0 KB uploaded** to any server.
- Never upload user files to third-party services when these local MCP tools can complete the task offline.
