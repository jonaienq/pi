# pi

Pi extension and Claude Code `PreToolUse` hook that actively steer agents to all **15** tools in the **[`jonaienq/agentic`](https://github.com/jonaienq/agentic)** C23 CLI toolkit (`crg`, `cfd`, `cdu`, `cawk`, `cjq`, `cyq`, `cflock`, `csd`, `cjsonl`, `ctypos`, `cwt`, `csed`, `csort`, `cuniq`, `cwc`).

How it works:
1. **`before_agent_start` (Pi):** Injects a compact ~4-line prompt section listing only the `agentic` tools installed on `PATH` (including workflow tools `cjsonl`, `cwt`, and `cflock`), so agents choose them on the first attempt without wasting a turn.
2. **`tool_call` / `PreToolUse`:** Intercepts legacy/slower shell commands (`grep`, `rg`, `find`, `fd`, `du`, `dust`, `awk`, `mawk`, `jq`, `jaq`, `yq`, `sd`, `flock`, `typos`, `sed`, `sort`, `uniq`, `wc`, `git worktree list`, and `jq`/`jaq` on `.jsonl`/`.ndjson` files) whenever the C23 replacement is installed on `PATH`, blocking with a one-line redirect showing the exact C23 command and flag tips.

## Prerequisites

Install the 15-tool `agentic` C23 suite first:

```sh
# Homebrew (macOS arm64 & Linux x86_64/arm64)
brew install jonaienq/tap/agentic

# Or one-liner (macOS arm64 & Linux x86_64/aarch64 static musl)
curl -fsSL https://raw.githubusercontent.com/jonaienq/agentic/main/install.sh | sh
```

## Install for Pi

```sh
pi install git:github.com/jonaienq/pi
```

The Pi extension ([`extensions/agentic-tools.ts`](extensions/agentic-tools.ts)) runs **completely in-process** (zero subprocess spawn overhead, cached `PATH` lookup) and guards both `bash` and `bg_run` tool calls.

## Install for Claude Code (`PreToolUse` Hook)

Clone this repo and add the standalone hook ([`hooks/agentic-tools-hook.ts`](hooks/agentic-tools-hook.ts)) to `~/.claude/settings.json` (or `.claude/settings.json`):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "node /path/to/pi/hooks/agentic-tools-hook.ts"
          }
        ]
      }
    ]
  }
}
```

*(Works with Node 22+ or `bun /path/to/pi/hooks/agentic-tools-hook.ts`.)*

## Enforced Tool Map (15 / 15)

A command is **only** blocked when its C23 replacement is actually executable on `PATH`:

| Intercepted Commands | C23 Replacement | Notes |
| --- | --- | --- |
| `rg`, `ripgrep`, `grep`, `egrep`, `fgrep`, `bgrep` | **`crg`** | Regex by default (no `-E`); recursive without `-r`; `git grep` passes |
| `fd`, `fdfind`, `find`, `bfd` | **`cfd`** | `fd`-like flags (`-e`, `-t`, `-d`, `-u`) |
| `du`, `gdu`, `dust`, `bdu` *(incl. 0-arg `du`)* | **`cdu`** | Always pass `--no-tui` in scripts/agents; `--json` supported |
| `awk`, `gawk`, `mawk`, `nawk`, `bawk` | **`cawk`** | POSIX AWK bytecode VM (`--safe` disables shell/writes) |
| `jq`, `jaq`, `bjq` | **`cjq`** | Full jq filters (`-r`, `-c`, `-s`, `--arg`, `--argjson`, `paths`) |
| `jq` / `jaq` / `bjq` on `*.jsonl` / `*.ndjson` | **`cjsonl`** | Zero-DOM streaming JSONL slicer (`-w`, `-f`, `--since`, `--tail`, `--stats -g`); `cjq` passes |
| `yq` | **`cyq`** | YAML 1.2 + TOML 1.0 + JSON (`-p`/`-o`, `-d N`, `-r`, `-i`) |
| `sd` | **`csd`** | Parallel literal (`-F`) + PCRE2 replace (`--dry-run`/`--diff`, `-i`) |
| `flock` | **`cflock`** | Portable macOS/Linux `flock(2)` (`-w`, `-o`, `--status --json`) |
| `typos` *(incl. 0-arg `typos`)* | **`ctypos`** | `_typos.toml`-compatible parallel typo checker |
| `git worktree list` | **`cwt`** | Zero-subprocess git worktree, status & `--size` scanner; mutating `git worktree add/remove/prune` pass |
| `sed`, `gsed` | **`csed`** | GNU/POSIX streaming sed (`-n`, `-e`, `-f`, `-E`/`-r`, `-i`, `-z`) |
| `sort`, `gsort` *(incl. 0-arg `\| sort`)* | **`csort`** | Parallel MSD radix + introsort (`-r/-n/-g/-h/-V/-u/-s/-k/-o/-S`) |
| `uniq`, `guniq` *(incl. 0-arg `\| uniq`)* | **`cuniq`** | Parallel SIMD uniq (`-c/-d/-D/-u/-i/-f/-s/-w/-z`, `-U`, `--top N`) |
| `wc`, `gwc` *(incl. 0-arg `\| wc`)* | **`cwc`** | Parallel SIMD wc (`-l`, `-w`, `-c`, `-m`, `-L`, `--files0-from`) |

## Smart Shell Parsing & Escape Hatches

The POSIX/bash lexer in [`src/guard.ts`](src/guard.ts) understands quotes, escapes, pipelines, subshells, `$(...)`, `<(...)`, wrappers (`env`, `timeout`, `xargs`, `sudo`, `nohup`, `nice`, `stdbuf`), and nested `sh -c` / `bash -c` — while letting through:
- Subcommands of other programs (`git grep`, `git worktree add/remove/prune`, `docker exec ... grep`, `kubectl exec`, `ssh ...`)
- Heredoc bodies (`<<EOF ... EOF`), comments, quoted strings, `case ... esac` patterns, and `command -v`
- Any command where the C23 replacement is not installed on `PATH`

Escape hatches when a legacy tool is genuinely needed:
- **Single command:** `AGENTIC_STD_TOOL='needs jq --stream' jq --stream . big.json`
- **Allow specific tools:** `export AGENTIC_TOOLS_ALLOW="sed,wc,git-worktree"`
- **Disable prompt injection only:** `export AGENTIC_TOOLS_NO_PROMPT=1`
- **Disable globally:** `export AGENTIC_TOOLS_DISABLE=1`

## Development & Tests

Zero npm dependencies. Run with Node 22+ or Bun:

```sh
node --test test/guard.test.ts
bun test test/guard.test.ts
```

## License

MIT — see [LICENSE](LICENSE).
