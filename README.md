# pi

Pi extension and Claude Code `PreToolUse` hook enforcing all **15** tools in **[`jonaienq/agentic`](https://github.com/jonaienq/agentic)** (`crg`, `cfd`, `cdu`, `cawk`, `cjq`, `cyq`, `cflock`, `csd`, `cjsonl`, `ctypos`, `cwt`, `csed`, `csort`, `cuniq`, `cwc`).

- **`before_agent_start` (Pi):** Injects a compact prompt section listing the installed `agentic` tools on `PATH` (including `cjsonl`, `cwt`, and `cflock`).
- **`tool_call` / `PreToolUse`:** Intercepts legacy shell commands whenever their C23 replacement is executable on `PATH`, blocking with a one-line redirect and flag summary.

## Prerequisites

Install [`jonaienq/agentic`](https://github.com/jonaienq/agentic):

```sh
# Homebrew (macOS arm64 & Linux x86_64/arm64)
brew install jonaienq/tap/agentic

# One-liner (macOS arm64 & Linux x86_64/aarch64 static musl)
curl -fsSL https://raw.githubusercontent.com/jonaienq/agentic/main/install.sh | sh
```

## Install for Pi

```sh
pi install git:github.com/jonaienq/pi
```

[`extensions/agentic-tools.ts`](extensions/agentic-tools.ts) runs in-process (cached `PATH` lookup, zero subprocess overhead) and guards `bash` and `bg_run`.

## Install for Claude Code (`PreToolUse` Hook)

Add [`hooks/agentic-tools-hook.ts`](hooks/agentic-tools-hook.ts) to `~/.claude/settings.json` or `.claude/settings.json` (runs on Node 22+ or `bun`):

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

## Enforced Tool Map (15 / 15)

A command is blocked only when its C23 replacement is executable on `PATH`:

| Intercepted Commands | C23 Replacement | Key Flags & Notes |
| --- | --- | --- |
| `rg`, `ripgrep`, `grep`, `egrep`, `fgrep`, `bgrep` | **`crg`** | Regex by default (`-E` accepted); recursive without `-r`; `git grep` passes |
| `fd`, `fdfind`, `find`, `bfd` | **`cfd`** | `fd`-like flags (`-e`, `-t`, `-d`, `-u`); accepts `[PATTERN] [PATH...]` or a single dir |
| `du`, `gdu`, `dust`, `bdu` *(incl. 0-arg)* | **`cdu`** | Always pass `--no-tui` in scripts/agents; `--json` supported |
| `awk`, `gawk`, `mawk`, `nawk`, `bawk` | **`cawk`** | POSIX AWK bytecode VM (`--safe` disables shell/writes) |
| `jq`, `jaq`, `bjq` | **`cjq`** | Full jq filters (`--stream`, `-r`, `-c`, `-s`, `--arg`, `--argjson`, `paths`) |
| `jq` / `jaq` / `bjq` on `*.jsonl` / `*.ndjson` | **`cjsonl`** | Zero-DOM streaming JSONL slicer (`-w`, `-f`, `--since`, `--tail`, `--stats -g`); `cjq` passes |
| `yq` | **`cyq`** | YAML 1.2, TOML 1.0, and JSON/JSONL (`-p`/`-o`, `-d N`, `-r`, `-s`, `-i`) |
| `sd` | **`csd`** | Parallel literal (`-F`) + PCRE2 replace (`--dry-run`/`--diff`, `-i`) |
| `flock` | **`cflock`** | Portable macOS/Linux `flock(2)` (`-w`, `-o`, `--status --json`) |
| `typos` *(incl. 0-arg)* | **`ctypos`** | `_typos.toml`-compatible typo checker (`--color never\|auto\|always`, `--format`, `-w`) |
| `git worktree list` | **`cwt`** | Zero-subprocess git worktree, status & `--size` scanner; `add`/`remove`/`prune` pass |
| `sed`, `gsed` | **`csed`** | GNU/POSIX streaming sed (`-n`, `-e`, `-f`, `-E`/`-r`, `-i`, `-z`) |
| `sort`, `gsort` *(incl. 0-arg)* | **`csort`** | Parallel MSD radix + introsort (`-r/-n/-g/-h/-V/-u/-s/-k/-o/-S`) |
| `uniq`, `guniq` *(incl. 0-arg)* | **`cuniq`** | Parallel SIMD uniq (`-c/-d/-D/-u/-i/-f/-s/-w/-z`, `-U`, `--top N`) |
| `wc`, `gwc` *(incl. 0-arg)* | **`cwc`** | Parallel SIMD wc (`-l`, `-w`, `-c`, `-m`, `-L`, `--files0-from`) |

## Shell Parsing & Escape Hatches

[`src/guard.ts`](src/guard.ts) parses quotes, escapes, pipelines, subshells, `$(...)`, `<(...)`, wrappers (`env`, `timeout`, `xargs`, `sudo`, `nohup`, `nice`, `stdbuf`), and nested `sh -c`/`bash -c`, while passing:
- Subcommands of other programs (`git grep`, `git worktree add/remove/prune`, `docker exec`, `kubectl exec`, `ssh`)
- Heredoc bodies, comments, quoted strings, `case ... esac` patterns, and `command -v`
- Commands whose C23 replacement is not on `PATH`

Escape hatches:
- **Single command:** `AGENTIC_STD_TOOL='needs gawk gensub' gawk '{print gensub(/a/,"b","g")}' file`
- **Allow list:** `export AGENTIC_TOOLS_ALLOW="sed,wc,git-worktree"`
- **Disable prompt section:** `export AGENTIC_TOOLS_NO_PROMPT=1`
- **Disable globally:** `export AGENTIC_TOOLS_DISABLE=1`

## Tests

```sh
node --test test/guard.test.ts
bun test test/guard.test.ts
```

## License

MIT — see [LICENSE](LICENSE).
