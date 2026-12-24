// Shell-command guard enforcing the jonaienq/agentic C23 CLI suite whenever a C23 replacement is
// installed on PATH. Parses POSIX/bash syntax (quotes, escapes, command substitutions, heredocs,
// pipelines, wrappers, nested `sh -c`) so commands run inside another program (`git grep`,
// `docker exec`, `kubectl exec`, `ssh`, heredoc bodies, script files) pass untouched.
//
// Escape hatches:
//   - Single command: `AGENTIC_STD_TOOL='<why>' <cmd> ...`
//   - Allow list:     `AGENTIC_TOOLS_ALLOW="sed,wc"`
//   - Disable all:    `AGENTIC_TOOLS_DISABLE=1`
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

const SEARCH =
  "patterns are regex by default (no -E); searches directories recursively without -r; `git grep` stays";
const FD_HINT = "fd-like flags; positional [PATTERN] [PATH...], so path-only uses `.` or --search-path";
const FIND_HINT = "for example `cfd -e md '' docs`, -t f, -d 2; -u also lists hidden and ignored files";
const DU_HINT =
  "always pass `--no-tui` in scripts/agents (its TUI can delete); `--json` prints disk_bytes, apparent_bytes and total_entries";
const AWK_HINT =
  "POSIX awk bytecode VM, without gawk-only gensub/asort/systime/strftime; `--safe` disables shell commands and file writes";
const JQ_HINT = "jq-compatible filters, without `--stream`; `-r`, `-c`, `-s`, `--arg`, `--argjson`, `paths` and `getpath` work";
const YQ_HINT = "YAML 1.2 + TOML 1.0 + JSON query/edit (`-p`/`-o`, `-d N`, `-r`, `-i`)";
const SD_HINT = "parallel literal (`-F`) + PCRE2 search-and-replace with `--dry-run`/`--diff` and atomic `-i`";
const FLOCK_HINT = "portable macOS/Linux `flock(2)` with fractional `-w`/`--timeout`, `-o`, and `--status --json`";
const TYPOS_HINT = "`_typos.toml`-compatible parallel typo checker (`--format brief|long|json`, `--diff`, `-w`)";
const SED_HINT = "GNU/POSIX streaming sed (`-n`, `-e`, `-f`, `-E`/`-r`, `-i[SUFFIX]`, `-z`) with SIMD + parallel chunk fast paths";
const SORT_HINT = "parallel radix + introsort (`-r`, `-n`, `-g`, `-h`, `-V`, `-f`, `-b`, `-d`, `-u`, `-s`, `-c`/`-C`, `-m`, `-t`, `-k`, `-o`, `-z`, `-S`)";
const UNIQ_HINT = "parallel SIMD uniq (`-c`, `-d`, `-D`, `-u`, `-i`, `-f`, `-s`, `-w`, `-z`) plus `-U`/`--unsorted` and `--top N`";
const WC_HINT = "parallel SIMD wc (`-l`, `-w`, `-c`, `-m`, `-L`, `--files0-from`, `--total`)";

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

  // JSON -> cjq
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

function standardTool(words: string[], installed: (tool: string) => boolean, allow: ReadonlySet<string>): string | undefined {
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
      return runs && words[i] !== undefined ? firstStandardTool(words[i]!, { installed, allow }) : undefined;
    }
    const wrapper = Object.hasOwn(WRAPPERS, name) ? WRAPPERS[name] : undefined;
    if (!wrapper) {
      if (allow.has(name)) return undefined;
      const tool = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
      if (!tool) return undefined;
      const hasArgs = words.length > i + 1;
      if (!hasArgs && !tool.allowNoArgs) return undefined;
      return installed(tool.use) ? name : undefined;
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

export function firstStandardTool(source: string, opts: GuardOptions = {}): string | undefined {
  const installed = opts.installed ?? isToolInstalled;
  const allow = opts.allow ?? parseAllowList();
  const commands: string[][] = [];
  read(source, 0, commands, false);
  for (const words of commands) {
    const found = standardTool(words, installed, allow);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function reason(name: string): string {
  const { use, hint } = TOOLS[name]!;
  return `agentic-tools: use \`${use}\` instead of \`${name}\` (${hint}). If \`${use}\` cannot do it, prefix: AGENTIC_STD_TOOL='<why>' ${name} ...`;
}

export function checkCommand(command: string, opts: GuardOptions = {}): { block: true; reason: string; tool: string } | undefined {
  if (process.env["AGENTIC_TOOLS_DISABLE"] === "1") return undefined;
  const found = firstStandardTool(command, opts);
  if (found === undefined) return undefined;
  return { block: true, reason: reason(found), tool: found };
}
