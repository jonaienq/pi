import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import agenticToolsExtension from "../extensions/agentic-tools.ts";
import { TOOLS, buildPromptHint, checkCommand, firstMatch, firstStandardTool, reason } from "../src/guard.ts";

const ALL_INSTALLED = () => true;
const NONE_INSTALLED = () => false;

describe("agentic-tools guard: tool coverage", () => {
  const cases: [string, string, string][] = [
    ["rg foo src/", "rg", "crg"],
    ["ripgrep foo src/", "ripgrep", "crg"],
    ["grep -rn foo src/", "grep", "crg"],
    ["egrep 'a|b' file.txt", "egrep", "crg"],
    ["fgrep literal file.txt", "fgrep", "crg"],
    ["bgrep foo src/", "bgrep", "crg"],
    ["fd '\\.ts$' src", "fd", "cfd"],
    ["fdfind foo .", "fdfind", "cfd"],
    ["find . -name '*.c'", "find", "cfd"],
    ["bfd -e c", "bfd", "cfd"],
    ["du -sh .", "du", "cdu"],
    ["du", "du", "cdu"],
    ["gdu -d 2 .", "gdu", "cdu"],
    ["dust -d 2 .", "dust", "cdu"],
    ["bdu --no-tui .", "bdu", "cdu"],
    ["awk '{print $1}' data.tsv", "awk", "cawk"],
    ["gawk '{s+=$1} END{print s}' a", "gawk", "cawk"],
    ["mawk '{print $2}' a", "mawk", "cawk"],
    ["nawk '{print $1}' a", "nawk", "cawk"],
    ["bawk '{print $1}' a", "bawk", "cawk"],
    ["jq '.items[]' data.json", "jq", "cjq"],
    ["jaq '.x' data.json", "jaq", "cjq"],
    ["bjq '.x' data.json", "bjq", "cjq"],
    ["yq '.metadata.name' deploy.yaml", "yq", "cyq"],
    ["sd foo bar file.txt", "sd", "csd"],
    ["flock /tmp/a.lock echo hi", "flock", "cflock"],
    ["typos src/", "typos", "ctypos"],
    ["typos", "typos", "ctypos"],
    ["sed -n '1,10p' file.txt", "sed", "csed"],
    ["gsed 's/foo/bar/g' file.txt", "gsed", "csed"],
    ["sort -rn scores.txt", "sort", "csort"],
    ["cat a.txt | sort", "sort", "csort"],
    ["gsort -u a.txt", "gsort", "csort"],
    ["uniq -c sorted.txt", "uniq", "cuniq"],
    ["cat a.txt | uniq", "uniq", "cuniq"],
    ["guniq -d sorted.txt", "guniq", "cuniq"],
    ["wc -l a.txt", "wc", "cwc"],
    ["git diff | wc", "wc", "cwc"],
    ["gwc -lwc a.txt", "gwc", "cwc"],
  ];

  for (const [cmd, expectedTool, expectedReplacement] of cases) {
    it(`blocks \`${cmd}\` -> ${expectedReplacement}`, () => {
      const found = firstStandardTool(cmd, { installed: ALL_INSTALLED, allow: new Set() });
      assert.equal(found, expectedTool);
      assert.equal(TOOLS[expectedTool]?.use, expectedReplacement);
      assert.match(reason(expectedTool), new RegExp(`use \`${expectedReplacement}\` instead of \`${expectedTool}\``));
    });
  }
});

describe("agentic-tools guard: cwt & cjsonl subcommand/extension rules", () => {
  it("redirects `git worktree list` (including with -C) to `cwt`", () => {
    const m1 = firstMatch("git worktree list", { installed: ALL_INSTALLED, allow: new Set() });
    assert.equal(m1?.tool, "git worktree list");
    assert.equal(m1?.use, "cwt");

    const m2 = firstMatch("git -C /tmp/repo worktree list --porcelain", { installed: ALL_INSTALLED, allow: new Set() });
    assert.equal(m2?.tool, "git worktree list");
    assert.equal(m2?.use, "cwt");
  });

  it("allows mutating git worktree subcommands and other git commands", () => {
    for (const cmd of [
      "git worktree add ../wt branch",
      "git worktree remove ../wt",
      "git worktree prune",
      "git status --porcelain",
      "git grep foo",
    ]) {
      assert.equal(firstMatch(cmd, { installed: ALL_INSTALLED, allow: new Set() }), undefined, cmd);
    }
  });

  it("honors AGENTIC_TOOLS_ALLOW=git-worktree and AGENTIC_STD_TOOL for git worktree list", () => {
    assert.equal(
      firstMatch("git worktree list", { installed: ALL_INSTALLED, allow: new Set(["git-worktree"]) }),
      undefined,
    );
    assert.equal(
      firstMatch("AGENTIC_STD_TOOL='need raw git porcelain' git worktree list --porcelain", {
        installed: ALL_INSTALLED,
        allow: new Set(),
      }),
      undefined,
    );
  });

  it("redirects jq/jaq/bjq on .jsonl/.ndjson files to `cjsonl` when installed", () => {
    const m1 = firstMatch("jq '.status' logs/events.jsonl", { installed: ALL_INSTALLED, allow: new Set() });
    assert.equal(m1?.tool, "jq");
    assert.equal(m1?.use, "cjsonl");

    const m2 = firstMatch("jaq -c 'select(.ok)' data.ndjson", { installed: ALL_INSTALLED, allow: new Set() });
    assert.equal(m2?.tool, "jaq");
    assert.equal(m2?.use, "cjsonl");

    // Falls back to cjq when cjsonl is not installed
    const m3 = firstMatch("jq '.status' logs/events.jsonl", {
      installed: (t) => t === "cjq",
      allow: new Set(),
    });
    assert.equal(m3?.use, "cjq");

    // cjq itself is never blocked on .jsonl
    assert.equal(firstMatch("cjq '.status' logs/events.jsonl", { installed: ALL_INSTALLED }), undefined);
  });
});

describe("agentic-tools guard: shell syntax, wrappers, and passthroughs", () => {
  it("allows commands when replacement binary is not installed", () => {
    assert.equal(firstStandardTool("grep foo bar", { installed: NONE_INSTALLED }), undefined);
    assert.equal(firstStandardTool("cat a | sort | uniq | wc -l", { installed: NONE_INSTALLED }), undefined);
    assert.equal(firstStandardTool("git worktree list", { installed: NONE_INSTALLED }), undefined);
  });

  it("allows C23 agentic tools themselves", () => {
    for (const cmd of [
      "crg foo src/",
      "cfd -e c src/",
      "cdu --no-tui -d 2 .",
      "cawk '{print $1}' a.tsv",
      "cjq '.a' a.json",
      "cyq '.a' a.yaml",
      "csd -F a b f.txt",
      "cflock /tmp/x.lock echo ok",
      "ctypos .",
      "csed 's/a/b/g' f.txt",
      "csort a.txt | cuniq -c | cwc -l",
      "cjsonl -w 'status>=500' -c a.jsonl",
      "cwt --size .",
    ]) {
      assert.equal(firstStandardTool(cmd, { installed: ALL_INSTALLED }), undefined);
    }
  });

  it("allows subcommands of other programs and remote execution", () => {
    for (const cmd of [
      "git grep foo",
      "git status --porcelain",
      "docker exec app grep foo /var/log/app.log",
      "kubectl exec pod -- sort /tmp/x",
      "ssh host 'grep foo /var/log/syslog'",
      "command -v grep",
      "which sed",
      "echo grep find sort uniq wc",
      "printf '%s\\n' 'sed s/a/b/'",
    ]) {
      assert.equal(firstStandardTool(cmd, { installed: ALL_INSTALLED }), undefined, cmd);
    }
  });

  it("ignores heredoc bodies and comments", () => {
    const cmd = `cat <<'EOF'\ngrep foo bar\nsed 's/a/b/' x\nsort | uniq | wc\nEOF\n# grep foo bar\necho done`;
    assert.equal(firstStandardTool(cmd, { installed: ALL_INSTALLED }), undefined);
  });

  it("does not trigger on case patterns, but catches commands inside case bodies", () => {
    const clean = `case "$x" in\n  grep|sed|sort|uniq|wc)\n    echo matched\n    ;;\n  du)\n    echo ok\n    ;;\nesac`;
    assert.equal(firstStandardTool(clean, { installed: ALL_INSTALLED }), undefined);
    const body = `case "$x" in\n  grep|sort)\n    wc -l file.txt\n    ;;\nesac`;
    assert.equal(firstStandardTool(body, { installed: ALL_INSTALLED }), "wc");
  });

  it("catches commands inside wrappers, pipelines, subshells, substitutions, and sh -c", () => {
    assert.equal(firstStandardTool("env LC_ALL=C sort a.txt", { installed: ALL_INSTALLED }), "sort");
    assert.equal(firstStandardTool("timeout 5 grep foo a.txt", { installed: ALL_INSTALLED }), "grep");
    assert.equal(firstStandardTool("xargs -0 grep foo", { installed: ALL_INSTALLED }), "grep");
    assert.equal(firstStandardTool("sudo -u root find /tmp -type f", { installed: ALL_INSTALLED }), "find");
    assert.equal(firstStandardTool("/usr/bin/sed -n '1p' a.txt", { installed: ALL_INSTALLED }), "sed");
    assert.equal(firstStandardTool("n=$(wc -l < a.txt)", { installed: ALL_INSTALLED }), "wc");
    assert.equal(firstStandardTool("sh -c 'cat a | uniq -c'", { installed: ALL_INSTALLED }), "uniq");
    assert.equal(firstStandardTool("bash -euo pipefail -c 'jq .x a.json'", { installed: ALL_INSTALLED }), "jq");
    assert.equal(firstStandardTool("diff <(sort a) <(sort b)", { installed: ALL_INSTALLED }), "sort");
    assert.equal(firstStandardTool("(cd src && rg needle .)", { installed: ALL_INSTALLED }), "rg");
  });

  it("honors AGENTIC_STD_TOOL per-command override", () => {
    assert.equal(
      firstStandardTool("AGENTIC_STD_TOOL='needs gawk gensub' gawk '{print gensub(/a/,\"b\",\"g\")}' big.txt", {
        installed: ALL_INSTALLED,
      }),
      undefined,
    );
    assert.equal(
      firstStandardTool("env AGENTIC_STD_TOOL='testing GNU flag' gsed -n '1p' a", { installed: ALL_INSTALLED }),
      undefined,
    );
    assert.equal(
      firstStandardTool("AGENTIC_STD_TOOL='' jq . a.json", { installed: ALL_INSTALLED }),
      "jq",
    );
  });

  it("honors AGENTIC_TOOLS_ALLOW allow list", () => {
    const allow = new Set(["sed", "wc"]);
    assert.equal(firstStandardTool("sed 's/a/b/' f | wc -l", { installed: ALL_INSTALLED, allow }), undefined);
    assert.equal(firstStandardTool("sed 's/a/b/' f | sort", { installed: ALL_INSTALLED, allow }), "sort");
  });
});

describe("Pi extension & standalone hook integration", () => {
  it("buildPromptHint lists only installed tools and returns undefined when none are installed", () => {
    assert.equal(buildPromptHint({ installed: NONE_INSTALLED }), undefined);

    const partial = buildPromptHint({ installed: (t) => t === "cjsonl" || t === "cwt" || t === "crg" });
    assert.ok(partial);
    assert.match(partial, /`crg`/);
    assert.match(partial, /`cjsonl`/);
    assert.match(partial, /`cwt`/);
    assert.doesNotMatch(partial, /`csort`/);

    const full = buildPromptHint({ installed: ALL_INSTALLED });
    assert.ok(full);
    for (const tool of ["crg", "cfd", "cdu", "cawk", "cjq", "cyq", "csd", "ctypos", "csed", "csort", "cuniq", "cwc", "cjsonl", "cwt", "cflock"]) {
      assert.match(full, new RegExp(`\`${tool}\\b`));
    }
  });

  it("registers both before_agent_start and tool_call handlers", () => {
    const handlers = new Map<string, (event: Record<string, unknown>) => unknown>();
    const fakePi = {
      on(name: string, fn: (event: Record<string, unknown>) => unknown) {
        handlers.set(name, fn);
      },
    };
    agenticToolsExtension(fakePi as never);
    assert.ok(handlers.has("before_agent_start"), "should register before_agent_start");
    assert.ok(handlers.has("tool_call"), "should register tool_call");

    // Non-shell tools always pass
    assert.equal(handlers.get("tool_call")!({ toolName: "read", input: { path: "grep" } }), undefined);

    // Direct checkCommand verification
    const verdict = checkCommand("wc -l README.md", { installed: ALL_INSTALLED });
    assert.equal(verdict?.block, true);
    assert.equal(verdict?.tool, "wc");
    assert.equal(verdict?.use, "cwc");

    // before_agent_start populates systemPromptOptions.sections if any tool is installed on host
    const sections: Record<string, string> = {};
    handlers.get("before_agent_start")!({ systemPromptOptions: { sections } });
    if (buildPromptHint()) {
      assert.ok(typeof sections["agentic_tools"] === "string" && sections["agentic_tools"].includes("agentic"));
    }

    // before_agent_start fallback appends to systemPrompt string
    const fallback = handlers.get("before_agent_start")!({ systemPrompt: "BASE" }) as { systemPrompt?: string } | undefined;
    if (buildPromptHint()) {
      assert.ok(fallback?.systemPrompt?.startsWith("BASE\n\n"));
    }
  });

  it("standalone Claude Code hook exits 0 on allowed or bypassed commands", () => {
    const hookPath = fileURLToPath(new URL("../hooks/agentic-tools-hook.ts", import.meta.url));
    const ok = spawnSync(process.execPath, [hookPath], {
      input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "echo hello" } }),
      encoding: "utf8",
    });
    assert.equal(ok.status, 0);

    const bypass = spawnSync(process.execPath, [hookPath], {
      input: JSON.stringify({
        tool_name: "Bash",
        tool_input: { command: "AGENTIC_STD_TOOL='test bypass' grep foo bar" },
      }),
      encoding: "utf8",
    });
    assert.equal(bypass.status, 0);
  });
});
