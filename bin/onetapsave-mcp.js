#!/usr/bin/env node
import { SERVER_INFO, startStdioServer } from "../src/mcp-server.js";
import { TOOLS } from "../src/tools/registry.js";

const arg = process.argv[2] || "";

if (arg === "--version" || arg === "-v") {
  process.stdout.write(`${SERVER_INFO.name} ${SERVER_INFO.version}\n`);
  process.exit(0);
}

if (arg === "--help" || arg === "-h") {
  process.stdout.write(
    `${SERVER_INFO.name} v${SERVER_INFO.version} — Zero-dependency local MCP server by OneTap Save (https://onetapsave.com)\n\n` +
    `Usage:\n` +
    `  npx -y onetapsave-mcp              Start MCP server over stdio\n` +
    `  onetapsave-mcp --list-tools        List available local tools\n` +
    `  onetapsave-mcp --version           Print version\n\n` +
    `Tools (${TOOLS.length}):\n` +
    TOOLS.map((t) => `  - ${t.name}: ${t.description.slice(0, 92)}`).join("\n") +
    `\n`
  );
  process.exit(0);
}

if (arg === "--list-tools") {
  process.stdout.write(JSON.stringify(TOOLS.map(({ name, description }) => ({ name, description })), null, 2) + "\n");
  process.exit(0);
}

startStdioServer();
