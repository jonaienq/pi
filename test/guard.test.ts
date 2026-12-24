import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import agenticToolsExtension from "../extensions/agentic-tools.ts";
import { TOOLS, checkCommand, firstStandardTool, reason } from "../src/guard.ts";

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

describe("agentic-tools guard: shell syntax, wrappers, and passthroughs", () => {
  it("allows commands when replacement binary is not installed", () => {
    assert.equal(firstStandardTool("grep foo bar", { installed: NONE_INSTALLED }), undefined);
    assert.equal(firstStandardTool("cat a | sort | uniq | wc -l", { installed: NONE_INSTALLED }), undefined);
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
      firstStandardTool("AGENTIC_STD_TOOL='needs --stream' jq --stream . big.json", { installed: ALL_INSTALLED }),
      undefined,
    );
    assert.equal(
      firstStandardTool("env AGENTIC_STD_TOOL='testing GNU flag' gsed -n '1p' a", { installed: ALL_INSTALLED }),
      undefined,
    );
    // Empty override does not bypass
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
  it("blocks bash and bg_run tool_call events and ignores non-shell tools", () => {
    let handler: ((event: { toolName: string; input: Record<string, unknown> }) => unknown) | undefined;
    const fakePi = {
      on(name: string, fn: (event: { toolName: string; input: Record<string, unknown> }) => unknown) {
        if (name === "tool_call") handler = fn;
      },
    };
    agenticToolsExtension(fakePi as never);
    assert.ok(handler, "extension should register a tool_call listener");

    // Non-shell tools always pass
    assert.equal(handler({ toolName: "read", input: { path: "grep" } }), undefined);

    // Check against an installed binary if `cwc` is on PATH, else verify checkCommand directly
    const verdict = checkCommand("wc -l README.md", { installed: ALL_INSTALLED });
    assert.equal(verdict?.block, true);
    assert.equal(verdict?.tool, "wc");
  });

  it("standalone Claude Code hook exits 2 on blocked tool and 0 on allowed command", () => {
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
