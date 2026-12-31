// Shell-command guard enforcing the jonaienq/agentic 15-tool C23 CLI suite whenever each C23
// replacement is installed on PATH. Parses POSIX/bash syntax (quotes, escapes, command
// substitutions, heredocs, pipelines, wrappers, nested `sh -c`) so commands run inside another
// program (`git grep`, `docker exec`, `kubectl exec`, `ssh`, heredoc bodies, script files) pass
// untouched.
//
// Escape hatches:
//   - Single command: `AGENTIC_STD_TOOL='<why>' <cmd> ...`
//   - Allow list:     `AGENTIC_TOOLS_ALLOW="sed,wc,git-worktree"`
//   - Disable all:    `AGENTIC_TOOLS_DISABLE=1`
//   - Disable prompt: `AGENTIC_TOOLS_NO_PROMPT=1`
//
// Fails open on any internal error: a habit guard, not a security boundary.

import { accessSync, constants as fsConstants } from "node:fs";
import { delimiter, join } from "node:path";

export interface ToolSpec {
  use: string;
  hint: string;
  /** True when the tool is commonly invoked with zero arguments (e.g. `cmd | sort | uniq | wc`, `du`, `typos`). */
  allowNoArgs?: boolean;
}

export interface GuardMatch {
  tool: string;
  use: string;
  hint: string;
}

const SEARCH =
  "patterns are regex by default (`-E` accepted); searches directories recursively without `-r`; `git grep` stays";
const FD_HINT = "fd-like flags; positional `[PATTERN] [PATH...]` or a single existing directory";
const FIND_HINT = "for example `cfd -e md '' docs` or `cfd -t f docs`, `-d 2`; `-u` includes hidden and ignored files";
const DU_HINT =
  "always pass `--no-tui` in scripts/agents (its TUI can delete); `--json` prints disk_bytes, apparent_bytes and total_entries";
const AWK_HINT =
  "POSIX awk bytecode VM, without gawk-only gensub/asort/systime/strftime; `--safe` disables shell commands and file writes";
const JQ_HINT = "jq-compatible filters including `--stream`, `-r`, `-c`, `-s`, `--arg`, `--argjson`, `paths` and `getpath`";
const JSONL_HINT =
  "zero-DOM streaming JSONL slicer (`-w 'k>=v'`, `--since`, `-f a,b`, `-c`, `--tail N`, `--stats field -g key`); use `cjq` for arbitrary jq transforms";
const YQ_HINT = "YAML 1.2 + TOML 1.0 + JSON/JSONL query/edit (`-p`/`-o`, `-d N`, `-r`, `-s`, `-i`)";
const SD_HINT = "parallel literal (`-F`) + PCRE2 search-and-replace with `--dry-run`/`--diff` and atomic `-i`";
const FLOCK_HINT = "portable macOS/Linux `flock(2)` with fractional `-w`/`--timeout`, `-o`, and `--status --json`";
const TYPOS_HINT = "`_typos.toml`-compatible parallel typo checker (`--color never|auto|always`, `--format brief|long|json`, `--diff`, `-w`)";
const WT_HINT = "zero-subprocess parallel git worktree, status & disk scanner (`cwt --pulse --json`, `cwt -w`, `cwt --size`)";
const SED_HINT = "GNU/POSIX streaming sed (`-n`, `-e`, `-f`, `-E`/`-r`, `-i[SUFFIX]`, `-z`) with SIMD + parallel chunk fast paths";
const SORT_HINT = "parallel radix + introsort (`-r`, `-n`, `-g`, `-h`, `-V`, `-f`, `-b`, `-d`, `-u`, `-s`, `-c`/`-C`, `-m`, `-t`, `-k`, `-o`, `-z`, `-S`)";
const UNIQ_HINT = "parallel SIMD uniq (`-c`, `-d`, `-D`, `-u`, `-i`, `-f`, `-s`, `-w`, `-z`) plus `-U`/`--unsorted` and `--top N`";
const WC_HINT = "parallel SIMD wc (`-l`, `-w`, `-c`, `-m`, `-L`, `--files0-from`, `--total`)";

export const AGENTIC_SUITE = [
  "crg",
  "cfd",
  "cdu",
  "cawk",
  "cjq",
  "cyq",
  "cflock",
  "csd",
  "cjsonl",
  "ctypos",
  "cwt",
  "csed",
  "csort",
  "cuniq",
  "cwc",
] as const;

export const TOOLS: Record<string, ToolSpec> = {
  // Search -> crg
  rg: { use: "crg", hint: SEARCH },
  ripgrep: { use: "crg", hint: SEARCH },
  grep: { use: "crg", hint: SEARCH },
  egrep: { use: "crg", hint: SEARCH },
  fgrep: { use: "crg", hint: `-F for plain text; ${SEARCH}` },
  bgrep: { use: "crg", hint: SEARCH },

  // File finding -> cfd
  fd: { use: "cfd", hint: FD_HINT },
  fdfind: { use: "cfd", hint: FD_HINT },
  find: { use: "cfd", hint: FIND_HINT },
  bfd: { use: "cfd", hint: FIND_HINT },

  // Disk usage -> cdu
  du: { use: "cdu", hint: DU_HINT, allowNoArgs: true },
  gdu: { use: "cdu", hint: DU_HINT, allowNoArgs: true },
  dust: { use: "cdu", hint: DU_HINT, allowNoArgs: true },
  bdu: { use: "cdu", hint: DU_HINT, allowNoArgs: true },

  // AWK -> cawk
  awk: { use: "cawk", hint: AWK_HINT },
  gawk: { use: "cawk", hint: AWK_HINT },
  mawk: { use: "cawk", hint: AWK_HINT },
  nawk: { use: "cawk", hint: AWK_HINT },
  bawk: { use: "cawk", hint: AWK_HINT },

  // JSON -> cjq (or cjsonl for .jsonl/.ndjson)
  jq: { use: "cjq", hint: JQ_HINT },
  jaq: { use: "cjq", hint: JQ_HINT },
  bjq: { use: "cjq", hint: JQ_HINT },

  // YAML / TOML / JSON -> cyq
  yq: { use: "cyq", hint: YQ_HINT },

  // Search-and-replace -> csd
  sd: { use: "csd", hint: SD_HINT },

  // File locking -> cflock
  flock: { use: "cflock", hint: FLOCK_HINT },

  // Typo checking -> ctypos
  typos: { use: "ctypos", hint: TYPOS_HINT, allowNoArgs: true },

  // Streaming sed -> csed
  sed: { use: "csed", hint: SED_HINT },
  gsed: { use: "csed", hint: SED_HINT },

  // Sort -> csort
  sort: { use: "csort", hint: SORT_HINT, allowNoArgs: true },
  gsort: { use: "csort", hint: SORT_HINT, allowNoArgs: true },

  // Uniq -> cuniq
  uniq: { use: "cuniq", hint: UNIQ_HINT, allowNoArgs: true },
  guniq: { use: "cuniq", hint: UNIQ_HINT, allowNoArgs: true },

  // Word count -> cwc
  wc: { use: "cwc", hint: WC_HINT, allowNoArgs: true },
  gwc: { use: "cwc", hint: WC_HINT, allowNoArgs: true },
};

const KEYWORDS = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{", "}", "time", "coproc"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*\+?=/;
const OVERRIDE_ASSIGNMENT = /^AGENTIC_STD_TOOL=.*\S/s;
const JSONL_ARG = /\.(jsonl|ndjson)$/i;
const JSON_TOOLS = new Set(["jq", "jaq", "bjq"]);
const GIT_VALUED_GLOBAL_OPTS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env"]);

// Commands that run the command after them, with their short options taking a value and positional operands before it.
const WRAPPERS: Record<string, { valued: string; operands: number }> = {
  env: { valued: "uCS", operands: 0 },
  command: { valued: "", operands: 0 },
  builtin: { valued: "", operands: 0 },
  exec: { valued: "a", operands: 0 },
  nohup: { valued: "", operands: 0 },
  nice: { valued: "n", operands: 0 },
  timeout: { valued: "ks", operands: 1 },
  gtimeout: { valued: "ks", operands: 1 },
  stdbuf: { valued: "ioe", operands: 0 },
  sudo: { valued: "ugpCD", operands: 0 },
  caffeinate: { valued: "tw", operands: 0 },
  xargs: { valued: "InPLsdEJRSa", operands: 0 },
};

function ansiEnd(source: string, from: number): number {
  let i = from;
  while (i < source.length && source[i] !== "'") i += source[i] === "\\" ? 2 : 1;
  return i;
}

function closing(source: string, from: number, open: string, close: string): number {
  let depth = 1;
  for (let i = from; i < source.length; i++) {
    const char = source[i];
    if (char === "\\") i++;
    else if (char === "$" && source[i + 1] === "'") i = ansiEnd(source, i + 2);
    else if (char === "$" && source[i + 1] === "(") i = read(source, i + 2, [], true);
    else if (char === "'") i = source.indexOf("'", i + 1);
    else if (char === '"') {
      for (i++; i < source.length && source[i] !== '"'; i++) {
        if (source[i] === "\\") i++;
        else if (source[i] === "$" && source[i + 1] === "(") i = read(source, i + 2, [], true);
      }
    } else if (char === open) depth++;
    else if (char === close && --depth === 0) return i;
    if (i < 0) break;
  }
  return source.length;
}

/**
 * Parses POSIX/bash shell source from `from` and appends every simple command (including those
 * inside command/process substitutions) to `commands` as unquoted words.
 */
function read(source: string, from: number, commands: string[][], inside: boolean): number {
  let words: string[] = [];
  let word: string | undefined;
  let target = false;
  const open: ("(" | "case")[] = [];
  let inCasePattern = false;
  let documents: { delimiter: string; tabs: boolean }[] = [];

  const endWord = () => {
    if (word !== undefined && !target) {
      if (words.every((w) => KEYWORDS.has(w))) {
        if (word === "case") open.push("case");
        if (word === "esac" && open.at(-1) === "case") {
          open.pop();
          inCasePattern = false;
        }
      }
      if (open.at(-1) === "case" && words.length >= 2 && words[0] === "case" && word === "in") {
        inCasePattern = true;
      }
      words.push(word);
    }
    if (word !== undefined) target = false;
    word = undefined;
  };

  const endCommand = () => {
    endWord();
    target = false;
    if (!inCasePattern && words.length > 0) commands.push(words);
    words = [];
  };

  const backticks = (at: number) => {
    let end = at;
    while (end < source.length && source[end] !== "`") end += source[end] === "\\" ? 2 : 1;
    read(source.slice(at, end), 0, commands, false);
    return end;
  };

  for (let i = from; i < source.length; i++) {
    const char = source[i]!;
    const next = source[i + 1];
    if (char === "\\") {
      if (next !== "\n") word = (word ?? "") + (next ?? "");
      i++;
    } else if (char === "$" && next === "'") {
      const end = ansiEnd(source, i + 2);
      word = (word ?? "") + source.slice(i + 2, end);
      i = end;
    } else if (char === "'") {
      const end = source.indexOf("'", i + 1);
      word = (word ?? "") + source.slice(i + 1, end < 0 ? undefined : end);
      i = end < 0 ? source.length : end;
    } else if (char === '"') {
      word ??= "";
      for (i++; i < source.length && source[i] !== '"'; i++) {
        if (source[i] === "\\") word += source[++i] ?? "";
        else if (source.startsWith("$((", i)) i = closing(source, i + 2, "(", ")");
        else if (source.startsWith("$(", i)) i = read(source, i + 2, commands, true);
        else if (source[i] === "`") i = backticks(i + 1);
        else word += source[i];
      }
    } else if (char === "$" && next === "(") {
      word ??= "";
      i = source[i + 2] === "(" ? closing(source, i + 2, "(", ")") : read(source, i + 2, commands, true);
    } else if (char === "$" && next === "{") {
      const end = closing(source, i + 2, "{", "}");
      word = (word ?? "") + source.slice(i, end + 1);
      i = end;
    } else if (char === "`") {
      word ??= "";
      i = backticks(i + 1);
    } else if ((char === "<" || char === ">") && next === "(") {
      word ??= "";
      i = read(source, i + 2, commands, true);
    } else if (char === "<" && next === "<" && source[i + 2] !== "<") {
      const start = /^<<(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([^\s;&|<>()]+))/.exec(source.slice(i, i + 200));
      endWord();
      if (start) documents.push({ delimiter: start[2] ?? start[3] ?? start[4] ?? "", tabs: start[1] === "-" });
      i += (start?.[0].length ?? 2) - 1;
    } else if (char === "<" || char === ">" || (char === "&" && next === ">")) {
      if (word !== undefined && /^\d+$/.test(word)) word = undefined;
      endWord();
      while (/[<>&|]/.test(source[i + 1] ?? "")) i++;
      target = true;
    } else if (char === "\n") {
      endCommand();
      for (const { delimiter: delim, tabs } of documents) {
        for (;;) {
          const end = source.indexOf("\n", i + 1);
          const line = source.slice(i + 1, end < 0 ? undefined : end);
          i = end < 0 ? source.length : end;
          if (end < 0 || (tabs ? line.replace(/^\t+/, "") : line) === delim) break;
        }
      }
      documents = [];
    } else if (char === ";" && next === ";") {
      endCommand();
      if (open.at(-1) === "case") inCasePattern = true;
      i++;
      if (source[i + 1] === "&") i++;
    } else if (char === ";" && next === "&") {
      endCommand();
      if (open.at(-1) === "case") inCasePattern = true;
      i++;
    } else if (char === ";" || char === "&" || char === "|") {
      endCommand();
    } else if (char === " " || char === "\t" || char === "\r") {
      endWord();
    } else if (char === "#" && word === undefined) {
      const end = source.indexOf("\n", i);
      i = (end < 0 ? source.length : end) - 1;
    } else if (char === "(") {
      if (inCasePattern) {
        words = [];
        word = undefined;
      } else {
        const first = word === undefined && words.every((w) => KEYWORDS.has(w));
        if (first && next === "(") i = closing(source, i + 1, "(", ")");
        else if (first) open.push("(");
        else i = read(source, i + 1, [], true);
        if (!word?.endsWith("=")) {
          words = [];
          word = undefined;
        }
      }
    } else if (char === ")") {
      if (word === "esac") endWord();
      if (inCasePattern) {
        inCasePattern = false;
        words = [];
        word = undefined;
      } else if (open.at(-1) === "(") {
        endCommand();
        open.pop();
      } else if (inside && open.length === 0) {
        endCommand();
        return i;
      } else {
        words = [];
        word = undefined;
      }
    } else {
      word = (word ?? "") + char;
    }
  }
  endCommand();
  return source.length;
}

export interface GuardOptions {
  installed?: (tool: string) => boolean;
  allow?: ReadonlySet<string>;
}

/** Detects `git [global opts...] worktree list ...` so `cwt` can replace read-only worktree listing. */
function isGitWorktreeList(words: string[], start: number): boolean {
  let j = start + 1;
  while (j < words.length && words[j]!.startsWith("-")) {
    const opt = words[j]!;
    if (opt === "--") {
      j++;
      break;
    }
    j++;
    if (GIT_VALUED_GLOBAL_OPTS.has(opt)) j++;
  }
  return words[j] === "worktree" && words[j + 1] === "list";
}

function matchCommand(words: string[], installed: (tool: string) => boolean, allow: ReadonlySet<string>): GuardMatch | undefined {
  let i = 0;
  const assignments = () => {
    while (ASSIGNMENT.test(words[i] ?? "")) {
      if (OVERRIDE_ASSIGNMENT.test(words[i]!)) return true;
      i++;
    }
    return false;
  };
  while (KEYWORDS.has(words[i] ?? "")) i++;
  if (assignments()) return undefined;
  for (;;) {
    const raw = words[i];
    const name = raw?.replace(/^.*\//, "");
    if (name === undefined) return undefined;
    if (SHELLS.has(name)) {
      let runs = false;
      for (i++; /^[-+]./.test(words[i] ?? ""); i++) {
        if (/^-[A-Za-z]*c/.test(words[i]!)) runs = true;
        if (/^[-+][A-Za-z]*[oO]$/.test(words[i]!)) i++;
      }
      return runs && words[i] !== undefined ? firstMatch(words[i]!, { installed, allow }) : undefined;
    }
    const wrapper = Object.hasOwn(WRAPPERS, name) ? WRAPPERS[name] : undefined;
    if (!wrapper) {
      // Special subcommand rule: `git worktree list` -> `cwt`
      if (name === "git" && isGitWorktreeList(words, i)) {
        if (allow.has("git-worktree") || allow.has("cwt")) return undefined;
        return installed("cwt") ? { tool: "git worktree list", use: "cwt", hint: WT_HINT } : undefined;
      }

      if (allow.has(name)) return undefined;
      const tool = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
      if (!tool) return undefined;
      const hasArgs = words.length > i + 1;
      if (!hasArgs && !tool.allowNoArgs) return undefined;

      // Special file-extension rule: `jq`/`jaq`/`bjq` on `.jsonl`/`.ndjson` -> `cjsonl` (if installed)
      if (JSON_TOOLS.has(name) && !allow.has("cjsonl") && installed("cjsonl")) {
        const targetsJsonl = words.slice(i + 1).some((w) => !w.startsWith("-") && JSONL_ARG.test(w));
        if (targetsJsonl) {
          return { tool: name, use: "cjsonl", hint: JSONL_HINT };
        }
      }

      return installed(tool.use) ? { tool: name, use: tool.use, hint: tool.hint } : undefined;
    }
    i++;
    if (name === "command" && /^-[pvV]*[vV]/.test(words[i] ?? "")) return undefined;
    for (; words[i]?.startsWith("-") && words[i] !== "-"; i++) {
      const option = words[i]!;
      if (option === "--") {
        i++;
        break;
      }
      if (/^-[A-Za-z]$/.test(option) && wrapper.valued.includes(option[1]!)) i++;
    }
    if (assignments()) return undefined;
    i += wrapper.operands;
  }
}

let cachedPathEnv: string | undefined;
const whichCache = new Map<string, boolean>();

export function isToolInstalled(tool: string, pathEnv: string = process.env["PATH"] ?? ""): boolean {
  if (pathEnv !== cachedPathEnv) {
    cachedPathEnv = pathEnv;
    whichCache.clear();
  }
  const hit = whichCache.get(tool);
  if (hit !== undefined) return hit;

  for (const dir of pathEnv.split(delimiter)) {
    if (!dir) continue;
    try {
      accessSync(join(dir, tool), fsConstants.X_OK);
      whichCache.set(tool, true);
      return true;
    } catch {
      // Not executable in this PATH entry.
    }
  }
  whichCache.set(tool, false);
  return false;
}

export function parseAllowList(raw: string | undefined = process.env["AGENTIC_TOOLS_ALLOW"]): Set<string> {
  const out = new Set<string>();
  if (!raw) return out;
  for (const item of raw.split(/[\s,]+/)) {
    if (item) out.add(item.trim());
  }
  return out;
}

export function firstMatch(source: string, opts: GuardOptions = {}): GuardMatch | undefined {
  const installed = opts.installed ?? isToolInstalled;
  const allow = opts.allow ?? parseAllowList();
  const commands: string[][] = [];
  read(source, 0, commands, false);
  for (const words of commands) {
    const found = matchCommand(words, installed, allow);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function firstStandardTool(source: string, opts: GuardOptions = {}): string | undefined {
  return firstMatch(source, opts)?.tool;
}

export function formatReason(match: GuardMatch): string {
  const prefixCmd = match.tool.includes(" ") ? match.tool : `${match.tool} ...`;
  return `agentic-tools: use \`${match.use}\` instead of \`${match.tool}\` (${match.hint}). If \`${match.use}\` cannot do it, prefix: AGENTIC_STD_TOOL='<why>' ${prefixCmd}`;
}

export function reason(name: string): string {
  if (name === "git worktree list") {
    return formatReason({ tool: name, use: "cwt", hint: WT_HINT });
  }
  const { use, hint } = TOOLS[name]!;
  return formatReason({ tool: name, use, hint });
}

export function checkCommand(
  command: string,
  opts: GuardOptions = {},
): { block: true; reason: string; tool: string; use: string } | undefined {
  if (process.env["AGENTIC_TOOLS_DISABLE"] === "1") return undefined;
  const match = firstMatch(command, opts);
  if (match === undefined) return undefined;
  return { block: true, reason: formatReason(match), tool: match.tool, use: match.use };
}

/**
 * Builds a concise system-prompt section listing only the `agentic` C23 tools currently installed
 * on PATH so agents pick them on the first attempt (including workflow tools like `cjsonl`, `cwt`,
 * and `cflock` that do not replace a single legacy Unix binary).
 */
export function buildPromptHint(opts: { installed?: (tool: string) => boolean } = {}): string | undefined {
  if (process.env["AGENTIC_TOOLS_DISABLE"] === "1" || process.env["AGENTIC_TOOLS_NO_PROMPT"] === "1") {
    return undefined;
  }
  const installed = opts.installed ?? isToolInstalled;
  const have = new Set(AGENTIC_SUITE.filter((t) => installed(t)));
  if (have.size === 0) return undefined;

  const lines: string[] = [
    "Fast C23 CLI tools from `jonaienq/agentic` are installed on PATH — prefer them over legacy Unix/Rust/Go equivalents (guarded on `bash`/`bg_run`):",
  ];

  const dropIns: string[] = [];
  if (have.has("crg")) dropIns.push("`crg` (grep/rg)");
  if (have.has("cfd")) dropIns.push("`cfd` (find/fd)");
  if (have.has("cdu")) dropIns.push("`cdu --no-tui` (du/dust)");
  if (have.has("cawk")) dropIns.push("`cawk` (awk/mawk)");
  if (have.has("cjq")) dropIns.push("`cjq` (jq/jaq)");
  if (have.has("cyq")) dropIns.push("`cyq` (yq/YAML/TOML)");
  if (have.has("csd")) dropIns.push("`csd` (sd/replace)");
  if (have.has("ctypos")) dropIns.push("`ctypos` (typos)");
  if (have.has("csed")) dropIns.push("`csed` (sed)");
  if (have.has("csort")) dropIns.push("`csort` (sort)");
  if (have.has("cuniq")) dropIns.push("`cuniq` (uniq, `-U`, `--top N`)");
  if (have.has("cwc")) dropIns.push("`cwc` (wc)");
  if (dropIns.length > 0) lines.push(`- Drop-in replacements: ${dropIns.join(", ")}.`);

  const workflow: string[] = [];
  if (have.has("cjsonl")) workflow.push("`cjsonl` (zero-DOM JSONL/NDJSON filter `-w`, `-f`, `--since`, reverse-seek `--tail` / `--last-ts`, exact `p50`–`p999` `--stats -g`)");
  if (have.has("cwt")) workflow.push("`cwt` (zero-subprocess parallel git worktree & status scanner: `cwt --pulse --json` / `cwt -w -u -a -s`)");
  if (have.has("cflock")) workflow.push("`cflock` (portable macOS/Linux `flock(2)` with `-w` timeout & `--status --json`)");
  if (workflow.length > 0) lines.push(`- Agentic workflow tools: ${workflow.join("; ")}.`);

  lines.push("- Bypass a single command when genuinely needed: `AGENTIC_STD_TOOL='<why>' <cmd> ...`");
  return lines.join("\n");
}
