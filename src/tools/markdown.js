// Zero-dependency HTML-to-Markdown, Obsidian/Notion transcript & viral breakdown prompts,
// and multi-platform Social Media Markdown formatter (WeChat MP, X Threads, LinkedIn, Xiaohongshu, Threads, Zhihu).

function escHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function decodeEntities(s) {
  return String(s || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function safeUrl(u) {
  const s = String(u || "").trim();
  return /^https?:\/\//i.test(s) ? s : "";
}

function yamlQuote(v) {
  return JSON.stringify(String(v || "").replace(/\r?\n/g, " ").trim());
}

function formatClock(sec) {
  const safe = Number.isFinite(sec) && sec >= 0 ? Math.floor(sec) : 0;
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/**
 * Convert subtitle cues into Obsidian/Notion-ready Markdown transcript.
 */
export function cuesToMarkdownTranscript(cues, { title = "", sourceUrl = "", label = "", frontmatter = true } = {}) {
  if (!Array.isArray(cues) || !cues.length) {
    throw new Error("No subtitle cues available to export");
  }
  const cleanTitle = String(title || "").trim();
  const lines = [];
  if (frontmatter) {
    lines.push("---");
    if (cleanTitle) lines.push(`title: ${yamlQuote(cleanTitle)}`);
    if (sourceUrl) lines.push(`source: ${yamlQuote(sourceUrl)}`);
    if (label) lines.push(`subtitle: ${yamlQuote(label)}`);
    lines.push(`exported_at: ${new Date().toISOString().slice(0, 10)}`);
    lines.push("tags:");
    lines.push("  - video-transcript");
    lines.push("  - onetapsave");
    lines.push("---", "");
  }
  if (cleanTitle) lines.push(`# ${cleanTitle}`);
  if (sourceUrl) lines.push(`- Source: ${sourceUrl}`);
  if (label) lines.push(`- Subtitle: ${label}`);
  if (cleanTitle || sourceUrl || label) lines.push("");
  for (const cue of cues) {
    const text = String(cue.text || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    lines.push(`- **[${formatClock(cue.start)}]** ${text}`);
  }
  return lines.join("\n") + "\n";
}

export function buildAiSummaryPrompt(cues, { title = "", sourceUrl = "", label = "", language = "en" } = {}) {
  const transcript = cuesToMarkdownTranscript(cues, { title, sourceUrl, label, frontmatter: false });
  const lang = String(language || "en").toLowerCase();
  if (lang.startsWith("zh")) {
    return [
      "请将以下带时间轴的视频文稿整理为可直接粘贴进 Obsidian / Notion 的结构化 Markdown 笔记：",
      "1. **一句话核心结论**",
      "2. **时间轴章节大纲**（按逻辑分段并保留关键 `[MM:SS]` 时间戳）",
      "3. **核心观点、金句数据与可落地行动清单**",
      "4. **Mermaid 思维导图**（输出一段 ```mermaid mindmap``` 代码块，一图看懂全片结构）",
      "",
      "---",
      transcript,
    ].join("\n");
  }
  return [
    "Please summarize the following timestamped video transcript into clean Obsidian/Notion-ready Markdown:",
    "1. **One-Sentence Core Takeaway**",
    "2. **Timestamped Chapter Outline** (logical sections with `[MM:SS]` markers)",
    "3. **Key Insights, Data Points & Actionable Steps**",
    "4. **Mermaid Mind Map** (fenced ```mermaid mindmap``` block capturing the structure)",
    "",
    "---",
    transcript,
  ].join("\n");
}

export function buildViralBreakdownPrompt(cues, { title = "", sourceUrl = "", label = "", language = "en" } = {}) {
  const transcript = cuesToMarkdownTranscript(cues, { title, sourceUrl, label, frontmatter: false });
  const lang = String(language || "en").toLowerCase();
  if (lang.startsWith("zh")) {
    return [
      "请扮演资深短视频与自媒体内容操盤手，对以下视频逐字稿输出「7 维度爆款拆解报告」：",
      "1. **黄金前 3 秒钩子拆解**：开头用了什么吸睛套路（反差/悬念/痛点直击/结果前置），为什么能拉高完播？",
      "2. **时间轴节奏与结构骨架**：按 `[MM:SS]` 拆出完整节拍（钩子 → 铺垫 → 反转 → 干货/高潮 → 结尾互动）。",
      "3. **爆款归因（附原文金句佐证）**：情绪价值、实用价值、反常识或社交货币分别体现在哪里？",
      "4. **目标受众与痛点画像**：谁会看到最后？精准击中了什么焦虑或渴望？",
      "5. **可复用爆款公式**：提炼一套「填空式脚本模板」，方便套用到其他选题。",
      "6. **差异化二创切入点**：给出 3 个不撞款的差异化改写角度。",
      "7. **可直接开拍的脚本大纲**：写一份 60 秒精简拍摄提纲，并附 3 条备选爆款标题/开头钩子。",
      "",
      "---",
      transcript,
    ].join("\n");
  }
  return [
    "Act as a senior short-form & YouTube content strategist. Break down the following video transcript into a 7-part Viral Breakdown Report:",
    "1. **0–3s Opening Hook**: What scroll-stopping hook is used and why does it hold retention?",
    "2. **Timestamped Pacing & Structure Skeleton**: Break down `[MM:SS]` beats (Hook → Setup → Turn → Payoff → CTA).",
    "3. **Evidence-Backed Viral Drivers**: Psychological triggers backed by verbatim quotes.",
    "4. **Target Audience & Pain Points**: Who watches to completion and what desire/problem is answered?",
    "5. **Reusable Script Formula**: Fill-in-the-blank template reusable for another topic.",
    "6. **Differentiation Angles**: 3 fresh non-copycat angles to outperform this piece.",
    "7. **Ready-to-Shoot 60s Production Brief**: Concise outline + 3 alternative hooks/titles.",
    "",
    "---",
    transcript,
  ].join("\n");
}

/**
 * Pure-JS zero-dependency HTML -> GitHub-Flavored Markdown converter (Node-safe, no DOM required).
 */
export function htmlToMarkdown(html, { frontmatter = false, title = "", sourceUrl = "", keepImages = true, keepLinks = true } = {}) {
  let s = String(html || "");
  const titleMatch = !title && s.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const resolvedTitle = title || (titleMatch ? decodeEntities(titleMatch[1]).trim() : "");

  // Strip noise blocks
  s = s.replace(/<(script|style|noscript|svg|iframe|head)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  s = s.replace(/<!--[\s\S]*?-->/g, "");

  // Preserve <pre><code> blocks first
  const codeBlocks = [];
  s = s.replace(/<pre\b[^>]*>\s*(?:<code\b([^>]*)>)?([\s\S]*?)(?:<\/code>)?\s*<\/pre>/gi, (_, attrs = "", body = "") => {
    const langM = String(attrs).match(/language-([a-z0-9_+-]+)/i);
    const lang = langM ? langM[1] : "";
    const idx = codeBlocks.push(`\n\`\`\`${lang}\n${decodeEntities(body.replace(/<[^>]+>/g, "")).trim()}\n\`\`\`\n`) - 1;
    return `\u0000PRE${idx}\u0000`;
  });

  // Tables
  s = s.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_, inner) => {
    const rows = [];
    for (const rm of inner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [];
      for (const cm of rm[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)) {
        cells.push(decodeEntities(cm[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim().replace(/\|/g, "\\|"));
      }
      if (cells.length) rows.push(cells);
    }
    if (!rows.length) return "";
    const cols = Math.max(...rows.map((r) => r.length));
    const pad = (r) => Array.from({ length: cols }, (_, i) => r[i] || "");
    const header = pad(rows[0]);
    const sep = Array.from({ length: cols }, () => "---");
    const body = rows.slice(1).map(pad);
    return "\n\n" + [header, sep, ...body].map((r) => `| ${r.join(" | ")} |`).join("\n") + "\n\n";
  });

  // Headings
  for (let lvl = 1; lvl <= 6; lvl++) {
    const re = new RegExp(`<h${lvl}\\b[^>]*>([\\s\\S]*?)<\\/h${lvl}>`, "gi");
    s = s.replace(re, (_, inner) => `\n\n${"#".repeat(lvl)} ${decodeEntities(inner.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim()}\n\n`);
  }

  // Blockquotes
  s = s.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
    const clean = decodeEntities(inner.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).trim();
    return "\n\n" + clean.split(/\n+/).map((l) => `> ${l.trim()}`).join("\n") + "\n\n";
  });

  // Images & links
  s = s.replace(/<img\b([^>]*)>/gi, (_, attrs) => {
    if (!keepImages) return "";
    const srcM = attrs.match(/\bsrc=["']([^"']+)["']/i);
    const altM = attrs.match(/\balt=["']([^"']*)["']/i);
    const src = srcM ? safeUrl(decodeEntities(srcM[1])) : "";
    return src ? `![${decodeEntities(altM ? altM[1] : "").trim()}](${src})` : "";
  });
  s = s.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_, attrs, inner) => {
    const text = decodeEntities(inner.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    if (!keepLinks) return text;
    const hrefM = attrs.match(/\bhref=["']([^"']+)["']/i);
    const href = hrefM ? safeUrl(decodeEntities(hrefM[1])) : "";
    return href ? `[${text || href}](${href})` : text;
  });

  // Inline formatting
  s = s.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_, i) => `**${i.trim()}**`);
  s = s.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_, i) => `*${i.trim()}*`);
  s = s.replace(/<(?:del|s)\b[^>]*>([\s\S]*?)<\/(?:del|s)>/gi, (_, i) => `~~${i.trim()}~~`);
  s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, i) => `\`${decodeEntities(i.replace(/<[^>]+>/g, "")).trim()}\``);

  // Lists & paragraphs
  s = s.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, i) => `\n- ${i.replace(/\n+/g, " ").trim()}`);
  s = s.replace(/<hr\b[^>]*\/?>/gi, "\n\n---\n\n");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(?:p|div|section|article|ul|ol)>/gi, "\n\n");
  s = s.replace(/<[^>]+>/g, "");
  s = decodeEntities(s);
  s = s.replace(/\u0000PRE(\d+)\u0000/g, (_, idx) => codeBlocks[Number(idx)]);
  s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

  if (frontmatter) {
    const fm = ["---"];
    if (resolvedTitle) fm.push(`title: ${yamlQuote(resolvedTitle)}`);
    if (sourceUrl) fm.push(`source: ${yamlQuote(sourceUrl)}`);
    fm.push(`clipped_at: ${new Date().toISOString().slice(0, 10)}`);
    fm.push("---", "");
    return fm.join("\n") + "\n" + s + "\n";
  }
  return s + "\n";
}

function toUnicodeBold(str) {
  return Array.from(str).map((ch) => {
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90) return String.fromCodePoint(0x1D5D4 + (c - 65));
    if (c >= 97 && c <= 122) return String.fromCodePoint(0x1D5EE + (c - 97));
    if (c >= 48 && c <= 57) return String.fromCodePoint(0x1D7EC + (c - 48));
    return ch;
  }).join("");
}

function weightedLen(s, cjkDouble) {
  if (!cjkDouble) return Array.from(s).length;
  let n = 0;
  for (const ch of Array.from(s)) n += ch.codePointAt(0) > 0x07FF ? 2 : 1;
  return n;
}

function splitThread(plain, maxWeight, cjkDouble) {
  const paras = plain.split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
  const chunks = [];
  let cur = "";
  const limit = maxWeight - 8;
  for (const p of paras) {
    const cand = cur ? `${cur}\n\n${p}` : p;
    if (weightedLen(cand, cjkDouble) <= limit) {
      cur = cand;
    } else {
      if (cur) chunks.push(cur);
      if (weightedLen(p, cjkDouble) <= limit) {
        cur = p;
      } else {
        const parts = p.split(/(?<=[。！？.!?])\s+|\n/);
        cur = "";
        for (const seg of parts) {
          if (!seg) continue;
          const next = cur ? `${cur}\n${seg}` : seg;
          if (weightedLen(next, cjkDouble) <= limit) {
            cur = next;
          } else {
            if (cur) chunks.push(cur);
            cur = seg;
          }
        }
      }
    }
  }
  if (cur) chunks.push(cur);
  if (chunks.length <= 1) return chunks;
  return chunks.map((c, idx) => `${c}\n\n(${idx + 1}/${chunks.length})`);
}

/**
 * Format Markdown for WeChat MP (inline CSS + footnotes), X/Twitter threads, LinkedIn, Xiaohongshu, Threads, or Zhihu.
 */
export function formatSocialMarkdown(markdown, { platform = "wechat", accent = "#2563eb", fontSize = 15, footnotes = true } = {}) {
  const mode = String(platform || "wechat").toLowerCase();
  const md = String(markdown || "").replace(/\r\n?/g, "\n");

  if (mode === "wechat" || mode === "zhihu") {
    const refs = [];
    const renderInline = (line) => {
      const codes = [];
      let s = escHtml(line).replace(/`([^`]+)`/g, (_, code) => {
        const i = codes.push(`<code style="font-family:ui-monospace,Menlo,monospace;font-size:${fontSize - 1.5}px;background:#eff6ff;color:${accent};padding:2px 6px;border-radius:4px;">${code}</code>`) - 1;
        return `\u0000C${i}\u0000`;
      });
      s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
        const u = safeUrl(url);
        if (!u) return label;
        if (mode === "wechat" && footnotes) {
          let idx = refs.indexOf(u);
          if (idx === -1) idx = refs.push(u) - 1;
          return `<span style="color:${accent};border-bottom:1px solid ${accent};">${label}</span><sup style="color:${accent};font-size:11px;">[${idx + 1}]</sup>`;
        }
        return `<a href="${escHtml(u)}" style="color:${accent};text-decoration:underline;">${label}</a>`;
      });
      s = s.replace(/\*\*([^*]+)\*\*/g, '<strong style="color:#0f172a;font-weight:700;">$1</strong>');
      s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
      s = s.replace(/\u0000C(\d+)\u0000/g, (_, i) => codes[Number(i)]);
      return s;
    };

    const lines = md.split("\n");
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i].trim();
      if (!l) continue;
      if (/^```/.test(l)) {
        const buf = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i].trim())) { buf.push(lines[i]); i++; }
        out.push(`<pre style="background:#0f172a;color:#e2e8f0;padding:14px 16px;border-radius:10px;overflow-x:auto;font-size:${fontSize - 2}px;line-height:1.6;"><code>${escHtml(buf.join("\n"))}</code></pre>`);
      } else if (/^#\s+/.test(l)) {
        out.push(`<h1 style="font-size:${fontSize + 7}px;font-weight:800;color:#0f172a;margin:8px 0 16px;">${renderInline(l.replace(/^#\s+/, ""))}</h1>`);
      } else if (/^##\s+/.test(l)) {
        out.push(`<h2 style="font-size:${fontSize + 3}px;font-weight:700;color:#0f172a;border-left:4px solid ${accent};padding-left:11px;margin:22px 0 12px;">${renderInline(l.replace(/^##\s+/, ""))}</h2>`);
      } else if (/^###\s+/.test(l)) {
        out.push(`<h3 style="font-size:${fontSize + 1}px;font-weight:700;color:${accent};margin:16px 0 8px;">${renderInline(l.replace(/^###\s+/, ""))}</h3>`);
      } else if (/^>\s?/.test(l)) {
        out.push(`<blockquote style="margin:12px 0;padding:10px 14px;background:#f8fafc;border-left:3.5px solid ${accent};color:#475569;">${renderInline(l.replace(/^>\s?/, ""))}</blockquote>`);
      } else if (/^[-*+]\s+/.test(l)) {
        const items = [];
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          items.push(`<li style="margin:5px 0;line-height:1.75;">${renderInline(lines[i].trim().replace(/^[-*+]\s+/, ""))}</li>`);
          i++;
        }
        i--;
        out.push(`<ul style="margin:10px 0;padding-left:22px;">${items.join("")}</ul>`);
      } else if (/^---+$/.test(l)) {
        out.push('<hr style="border:0;border-top:1px solid #e2e8f0;margin:18px 0;">');
      } else {
        out.push(`<p style="margin:11px 0;font-size:${fontSize}px;line-height:1.8;color:#1e293b;">${renderInline(l)}</p>`);
      }
    }
    if (refs.length) {
      out.push(
        `<section style="margin-top:20px;padding-top:12px;border-top:1px dashed #cbd5e1;">` +
        `<p style="font-size:13px;font-weight:700;color:#475569;margin:0 0 6px;">References</p>` +
        refs.map((u, idx) => `<p style="font-size:12px;color:#64748b;margin:2px 0;">[${idx + 1}] ${escHtml(u)}</p>`).join("") +
        `</section>`
      );
    }
    return {
      platform: mode,
      format: "html",
      footnotesCount: refs.length,
      output: `<section style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;font-size:${fontSize}px;color:#1e293b;">${out.join("")}</section>`,
    };
  }

  // Plain-text social formats (x, threads, linkedin, xhs)
  const numIcons = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣"];
  let h2 = 0;
  const cleanInline = (s) => s
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, l, u) => (mode === "xhs" ? l : `${l} (${u})`))
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, mode === "linkedin" ? (_, b) => toUnicodeBold(b) : "$1")
    .replace(/\*([^*]+)\*/g, "$1");

  const plainLines = [];
  for (const raw of md.split("\n")) {
    const l = raw.trim();
    if (/^```/.test(l)) continue;
    if (!l) { plainLines.push(""); continue; }
    if (/^#\s+/.test(l)) {
      const t = cleanInline(l.replace(/^#\s+/, ""));
      plainLines.push(mode === "xhs" ? `✨ ${t} ✨` : (mode === "linkedin" ? toUnicodeBold(t) : t));
    } else if (/^##\s+/.test(l)) {
      const t = cleanInline(l.replace(/^##\s+/, ""));
      plainLines.push(mode === "xhs" ? `${numIcons[h2++] || "📌"} ${t}` : (mode === "linkedin" ? `▸ ${toUnicodeBold(t)}` : `▸ ${t}`));
    } else if (/^[-*+]\s+/.test(l)) {
      plainLines.push(`${mode === "xhs" ? "✅ " : "• "}${cleanInline(l.replace(/^[-*+]\s+/, ""))}`);
    } else if (/^>\s?/.test(l)) {
      plainLines.push(`💬 ${cleanInline(l.replace(/^>\s?/, ""))}`);
    } else {
      plainLines.push(cleanInline(l));
    }
  }
  const plain = plainLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();

  if (mode === "x" || mode === "threads") {
    const maxW = mode === "x" ? 280 : 500;
    const posts = splitThread(plain, maxW, mode === "x");
    return {
      platform: mode,
      format: "thread",
      postCount: posts.length,
      maxWeight: maxW,
      posts,
      output: posts.join("\n\n---\n\n"),
    };
  }
  return {
    platform: mode,
    format: "text",
    charCount: Array.from(plain).length,
    limitWarning: mode === "xhs" && Array.from(plain).length > 1000,
    aboveFoldPreview: mode === "linkedin" ? plain.slice(0, 210) : undefined,
    output: plain,
  };
}
