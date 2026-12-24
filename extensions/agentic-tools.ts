// Pi extension: enforces jonaienq/agentic C23 CLI tools on `bash` and `bg_run` tool calls.
// Runs completely in-process (zero subprocess overhead) and only blocks a standard tool when its
// C23 replacement is actually installed on PATH. Fails open on any internal error.
//
// Install: `pi install git:github.com/jonaienq/pi`
// Escape hatches:
//   - Single command: `AGENTIC_STD_TOOL='<why>' <cmd> ...`
//   - Allow specific tools: `AGENTIC_TOOLS_ALLOW="sed,wc"`
//   - Disable globally: `AGENTIC_TOOLS_DISABLE=1`

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { checkCommand } from "../src/guard.ts";

const SHELL_TOOLS = new Set(["bash", "bg_run"]);

export default function agenticToolsExtension(pi: ExtensionAPI) {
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
