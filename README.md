# pi

Pi extension and Claude Code `PreToolUse` hook that automatically enforce the **[`jonaienq/agentic`](https://github.com/jonaienq/agentic)** C23 CLI toolkit (`crg`, `cfd`, `cdu`, `cawk`, `cjq`, `cyq`, `csd`, `cflock`, `ctypos`, `csed`, `csort`, `cuniq`, `cwc`).

Whenever an agent tries to run a legacy or slower tool (`grep`, `rg`, `find`, `fd`, `du`, `dust`, `awk`, `mawk`, `jq`, `jaq`, `yq`, `sd`, `flock`, `typos`, `sed`, `sort`, `uniq`, `wc`) **and its `agentic` C23 replacement is installed on `PATH`**, the hook blocks the call with a one-line redirect showing the exact C23 command and key flag differences.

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

## Enforced Tool Map

A standard tool is **only** blocked when its C23 replacement is actually executable on `PATH`:

| Intercepted Commands | C23 Replacement | Notes |
| --- | --- | --- |
| `rg`, `ripgrep`, `grep`, `egrep`, `fgrep`, `bgrep` | **`crg`** | Regex by default (no `-E`); recursive without `-r`; `git grep` passes |
| `fd`, `fdfind`, `find`, `bfd` | **`cfd`** | `fd`-like flags (`-e`, `-t`, `-d`, `-u`) |
| `du`, `gdu`, `dust`, `bdu` | **`cdu`** | Always pass `--no-tui` in scripts/agents; `--json` supported |
| `awk`, `gawk`, `mawk`, `nawk`, `bawk` | **`cawk`** | POSIX AWK bytecode VM (`--safe` disables shell/writes) |
| `jq`, `jaq`, `bjq` | **`cjq`** | Full jq filters (`-r`, `-c`, `-s`, `--arg`, `--argjson`, `paths`) |
| `yq` | **`cyq`** | YAML 1.2 + TOML 1.0 + JSON (`-p`/`-o`, `-d N`, `-r`, `-i`) |
| `sd` | **`csd`** | Parallel literal (`-F`) + PCRE2 replace (`--dry-run`/`--diff`, `-i`) |
| `flock` | **`cflock`** | Portable macOS/Linux `flock(2)` (`-w`, `-o`, `--status --json`) |
| `typos` | **`ctypos`** | `_typos.toml`-compatible parallel typo checker |
| `sed`, `gsed` | **`csed`** | GNU/POSIX streaming sed (`-n`, `-e`, `-f`, `-E`/`-r`, `-i`, `-z`) |
| `sort`, `gsort` | **`csort`** | Parallel MSD radix + introsort (`-r/-n/-g/-h/-V/-u/-s/-k/-o/-S`) |
| `uniq`, `guniq` | **`cuniq`** | Parallel SIMD uniq (`-c/-d/-D/-u/-i/-f/-s/-w/-z`, `-U`, `--top N`) |
| `wc`, `gwc` | **`cwc`** | Parallel SIMD wc (`-l`, `-w`, `-c`, `-m`, `-L`, `--files0-from`) |

*(Also included in `agentic`: **`cjsonl`** for streaming JSONL slicing/percentiles and **`cwt`** for zero-subprocess git worktree scanning.)*

## Smart Shell Parsing & Escape Hatches

The POSIX/bash lexer in [`src/guard.ts`](src/guard.ts) understands quotes, escapes, pipelines, subshells, `$(...)`, `<(...)`, wrappers (`env`, `timeout`, `xargs`, `sudo`, `nohup`, `nice`, `stdbuf`), and nested `sh -c` / `bash -c` — while letting through:
- Subcommands of other programs (`git grep`, `docker exec ... grep`, `kubectl exec ...`, `ssh ...`)
- Heredoc bodies (`<<EOF ... EOF`), comments, quoted strings, `case ... esac` patterns, and `command -v`
- Any command where the C23 replacement is not installed on `PATH`

Escape hatches when a legacy tool is genuinely needed:
- **Single command:** `AGENTIC_STD_TOOL='needs jq --stream' jq --stream . big.json`
- **Allow specific tools:** `export AGENTIC_TOOLS_ALLOW="sed,wc"`
- **Disable globally:** `export AGENTIC_TOOLS_DISABLE=1`

## Development & Tests

Zero npm dependencies. Run with Node 22+ or Bun:

```sh
node --test test/guard.test.ts
bun test test/guard.test.ts
```

## License

MIT — see [LICENSE](LICENSE).
