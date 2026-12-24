#!/usr/bin/env -S node
// Standalone PreToolUse hook for Claude Code (or any JSON stdin/exit-2 hook runner).
// Reads `{ tool_name, tool_input: { command } }` from stdin, writes one-line reason to stderr and
// exits with code 2 when a guarded standard tool should be replaced by an installed `agentic` tool.
// Fails open (exit 0) on any error.

import { checkCommand } from "../src/guard.ts";

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

try {
  const raw = await readStdin();
  if (raw.trim().length > 0) {
    const payload = JSON.parse(raw) as {
      tool_name?: unknown;
      tool_input?: { command?: unknown };
    };
    const toolName = payload.tool_name;
    const command = payload.tool_input?.command;
    if ((toolName === "Bash" || toolName === "bash" || toolName === "bg_run") && typeof command === "string") {
      const verdict = checkCommand(command);
      if (verdict) {
        process.stderr.write(`${verdict.reason}\n`);
        process.exit(2);
      }
    }
  }
} catch {
  // Always fail open.
}
