// Zero-dependency Model Context Protocol (MCP) stdio JSON-RPC 2.0 server.
// Compatible with Claude Code, Cursor, OpenAI Codex, Windsurf, and Claude Desktop.

import { PROMPTS, TOOLS } from "./tools/registry.js";

export const SERVER_INFO = {
  name: "onetapsave-mcp",
  version: "1.0.0",
};

const SUPPORTED_PROTOCOLS = new Set(["2025-03-26", "2024-11-05"]);

export async function handleRpcMessage(msg) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return {
      jsonrpc: "2.0",
      id: msg && msg.id !== undefined ? msg.id : null,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
    };
  }

  const isNotification = msg.id === undefined;

  if (msg.method === "notifications/initialized" || msg.method === "notifications/cancelled") {
    return null;
  }

  const ok = (result) => (isNotification ? null : { jsonrpc: "2.0", id: msg.id, result });
  const fail = (code, message) => (isNotification ? null : { jsonrpc: "2.0", id: msg.id, error: { code, message } });

  try {
    switch (msg.method) {
      case "initialize": {
        const reqProto = msg.params?.protocolVersion;
        const protocolVersion = SUPPORTED_PROTOCOLS.has(reqProto) ? reqProto : "2024-11-05";
        return ok({
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: SERVER_INFO,
          instructions:
            "OneTap Save local MCP server (zero dependencies, 0 KB uploaded). Use mp4_embed_subtitles for zero-reencode MP4 tx3g soft-subtitle muxing without FFmpeg, subtitle_convert_and_merge / subtitle_to_markdown for subtitle workflows, jpeg_inspect_exif / jpeg_strip_exif for lossless EXIF/GPS privacy cleanup, and html_to_markdown / social_format_markdown for publishing workflows.",
        });
      }

      case "ping":
        return ok({});

      case "tools/list":
        return ok({
          tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
        });

      case "tools/call": {
        const toolName = msg.params?.name;
        const args = msg.params?.arguments || {};
        const tool = TOOLS.find((t) => t.name === toolName);
        if (!tool) {
          return fail(-32602, `Unknown tool: ${toolName}`);
        }
        try {
          const data = await tool.handler(args);
          return ok({
            content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          });
        } catch (err) {
          return ok({
            isError: true,
            content: [{ type: "text", text: `Error in ${toolName}: ${err?.message || String(err)}` }],
          });
        }
      }

      case "prompts/list":
        return ok({
          prompts: PROMPTS.map(({ name, description, arguments: args }) => ({
            name,
            description,
            arguments: args,
          })),
        });

      case "prompts/get": {
        const promptName = msg.params?.name;
        const prompt = PROMPTS.find((p) => p.name === promptName);
        if (!prompt) return fail(-32602, `Unknown prompt: ${promptName}`);
        return ok(await prompt.get(msg.params?.arguments || {}));
      }

      default:
        return fail(-32601, `Method not found: ${msg.method}`);
    }
  } catch (err) {
    return fail(-32603, err?.message || String(err));
  }
}

/**
 * Start MCP server on stdio. Auto-detects newline-delimited JSON-RPC vs Content-Length framing.
 */
export function startStdioServer(input = process.stdin, output = process.stdout) {
  let buffer = Buffer.alloc(0);
  let useContentLength = false;

  const writeResponse = (obj) => {
    if (!obj) return;
    const json = JSON.stringify(obj);
    if (useContentLength) {
      const byteLen = Buffer.byteLength(json, "utf8");
      output.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
    } else {
      output.write(json + "\n");
    }
  };

  let chain = Promise.resolve();
  const dispatch = (rawJson) => {
    chain = chain.then(async () => {
      let parsed;
      try {
        parsed = JSON.parse(rawJson);
      } catch {
        writeResponse({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        });
        return;
      }
      const res = await handleRpcMessage(parsed);
      writeResponse(res);
    }).catch((err) => {
      process.stderr.write(`[onetapsave-mcp] fatal: ${err?.stack || err}\n`);
    });
  };

  const pump = () => {
    while (buffer.length > 0) {
      // Check for Content-Length framing (LSP-style)
      const headPreview = buffer.subarray(0, Math.min(32, buffer.length)).toString("ascii");
      if (/^Content-Length:/i.test(headPreview)) {
        useContentLength = true;
        const sepIdx = buffer.indexOf("\r\n\r\n");
        if (sepIdx === -1) return;
        const header = buffer.subarray(0, sepIdx).toString("ascii");
        const m = header.match(/Content-Length:\s*(\d+)/i);
        if (!m) {
          buffer = buffer.subarray(sepIdx + 4);
          continue;
        }
        const len = Number(m[1]);
        const bodyStart = sepIdx + 4;
        if (buffer.length < bodyStart + len) return;
        const body = buffer.subarray(bodyStart, bodyStart + len).toString("utf8");
        buffer = buffer.subarray(bodyStart + len);
        dispatch(body);
        continue;
      }

      // Standard MCP newline-delimited JSON-RPC
      const nlIdx = buffer.indexOf(0x0A);
      if (nlIdx === -1) return;
      const line = buffer.subarray(0, nlIdx).toString("utf8").trim();
      buffer = buffer.subarray(nlIdx + 1);
      if (line) dispatch(line);
    }
  };

  input.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
    pump();
  });

  input.on("end", () => {
    const tail = buffer.toString("utf8").trim();
    if (tail && !useContentLength) dispatch(tail);
  });
}
