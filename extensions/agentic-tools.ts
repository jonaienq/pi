// Pi extension: enforces and advertises all 15 jonaienq/agentic C23 CLI tools.
// - `before_agent_start`: appends a concise ~4-line prompt section listing installed `agentic` tools
//   (including `cjsonl`, `cwt`, and `cflock`) so agents pick them on the first try.
// - `tool_call`: blocks legacy/slower commands on `bash` and `bg_run` when the C23 replacement is
//   installed on PATH, running completely in-process with zero subprocess overhead.
//
// Install: `pi install git:github.com/jonaienq/pi`
// Escape hatches:
//   - Single command:       `AGENTIC_STD_TOOL='<why>' <cmd> ...`
//   - Allow specific tools: `AGENTIC_TOOLS_ALLOW="sed,wc,git-worktree"`
//   - Disable prompt hint:  `AGENTIC_TOOLS_NO_PROMPT=1`
//   - Disable globally:     `AGENTIC_TOOLS_DISABLE=1`

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { buildPromptHint, checkCommand } from "../src/guard.ts";

const SHELL_TOOLS = new Set(["bash", "bg_run"]);

export default function agenticToolsExtension(pi: ExtensionAPI) {
  pi.on("before_agent_start", (event) => {
    try {
      const hint = buildPromptHint();
      if (!hint) return undefined;

      const ev = event as {
        systemPrompt?: unknown;
        systemPromptOptions?: { sections?: Record<string, string> };
      };

      // Prefer Pi's cache-friendly mutable `systemPromptOptions.sections` when available.
      if (ev.systemPromptOptions && typeof ev.systemPromptOptions === "object") {
        ev.systemPromptOptions.sections = ev.systemPromptOptions.sections ?? {};
        ev.systemPromptOptions.sections["agentic_tools"] = hint;
        return undefined;
      }

      if (typeof ev.systemPrompt === "string") {
        return { systemPrompt: `${ev.systemPrompt}\n\n${hint}` };
      }
      return undefined;
    } catch {
      return undefined;
    }
  });

  pi.on("tool_call", (event) => {
    try {
      if (!SHELL_TOOLS.has(event.toolName)) return undefined;
      const command = (event.input as Record<string, unknown> | undefined)?.["command"];
      if (typeof command !== "string" || command.length === 0) return undefined;
      const verdict = checkCommand(command);
      return verdict ? { block: true, reason: verdict.reason } : undefined;
    } catch {
      // Habit guard, not a security boundary: always fail open.
      return undefined;
    }
  });
}
