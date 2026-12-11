import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const toolingRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const guardScriptFromToolingRoot = "scripts/agent-files-guard.ts";
const guardScriptRelativePath = ".github/scripts/agent-files-guard.ts";
const nodeArgs = ["--experimental-strip-types", guardScriptFromToolingRoot];
const gitExecutable = process.env.AGENT_FILES_GIT_PATH ?? "git";

function initGitRepo(directory: string): void {
  execFileSync(gitExecutable, ["init"], { cwd: directory, stdio: "pipe" });
  execFileSync(gitExecutable, ["config", "user.email", "agent@example.com"], {
    cwd: directory,
    stdio: "pipe",
  });
  execFileSync(gitExecutable, ["config", "user.name", "Agent"], { cwd: directory, stdio: "pipe" });
}

function commitAll(directory: string, message: string): void {
  execFileSync(gitExecutable, ["add", "-A"], { cwd: directory, stdio: "pipe" });
  execFileSync(gitExecutable, ["commit", "-m", message], { cwd: directory, stdio: "pipe" });
}

function createGuardFixture(prefix: string): string {
  const tempDir = mkdtempSync(join(tmpdir(), prefix));
  mkdirSync(join(tempDir, ".github"), { recursive: true });
  writeFileSync(join(tempDir, "README.md"), "# fixture\n", "utf8");
  initGitRepo(tempDir);
  commitAll(tempDir, "init");
  return tempDir;
}

void test("parseAllowFileLines rejects opt-in without reason", async () => {
  const { parseAllowFileLines } = await import("./agent-files-guard.ts");
  const parsed = parseAllowFileLines(".mcp.json\n");
  assert.equal(parsed.excludeGlobs.length, 0);
  assert.equal(parsed.issues.length, 1);
  assert.match(parsed.issues[0]?.message ?? "", /no '# reason:/);
});

void test("parseAllowFileLines rejects empty reason text", async () => {
  const { parseAllowFileLines, allowLineReasonIssue } = await import("./agent-files-guard.ts");
  assert.match(allowLineReasonIssue(".mcp.json # reason:") ?? "", /empty/);
  const parsed = parseAllowFileLines(".mcp.json # reason:   \n");
  assert.equal(parsed.excludeGlobs.length, 0);
  assert.equal(parsed.issues.length, 1);
  assert.match(parsed.issues[0]?.message ?? "", /empty '# reason:'/);
});

void test("parseAllowFileLines accepts reasoned opt-in", async () => {
  const { parseAllowFileLines } = await import("./agent-files-guard.ts");
  const parsed = parseAllowFileLines(".mcp.json # reason: shared team MCP config\n");
  assert.deepEqual(parsed.excludeGlobs, [".mcp.json"]);
  assert.equal(parsed.issues.length, 0);
});

void test("agent-files-guard passes on this repository", () => {
  const output = execFileSync(process.execPath, nodeArgs, {
    cwd: toolingRoot,
    encoding: "utf8",
  });
  assert.match(output, /No agent\/local working files tracked/);
});

void test("flags tracked CLAUDE.md and nested agent state", { timeout: 30_000 }, async () => {
  const { evaluateAgentFilesGuard } = await import("./agent-files-guard.ts");
  const tempDir = createGuardFixture("agent-guard-bad-");
  try {
    writeFileSync(join(tempDir, "CLAUDE.md"), "no\n", "utf8");
    mkdirSync(join(tempDir, "pkg", ".omo", "run"), { recursive: true });
    writeFileSync(join(tempDir, "pkg", ".omo", "run", "state.json"), "{}\n", "utf8");
    commitAll(tempDir, "agent junk");
    const result = evaluateAgentFilesGuard(tempDir);
    assert.ok(result.trackedViolations.includes("CLAUDE.md"));
    assert.ok(result.trackedViolations.includes("pkg/.omo/run/state.json"));
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

void test("allows .agents/skills but denies other .agents paths", { timeout: 30_000 }, async () => {
  const { evaluateAgentFilesGuard } = await import("./agent-files-guard.ts");
  const tempDir = createGuardFixture("agent-guard-skills-");
  try {
    mkdirSync(join(tempDir, ".agents", "skills", "lint"), { recursive: true });
    writeFileSync(join(tempDir, ".agents", "skills", "lint", "SKILL.md"), "# skill\n", "utf8");
    mkdirSync(join(tempDir, "nested", ".agents", "skills", "x"), { recursive: true });
    writeFileSync(join(tempDir, "nested", ".agents", "skills", "x", "SKILL.md"), "# nested\n", "utf8");
    mkdirSync(join(tempDir, ".agents", "state"), { recursive: true });
    writeFileSync(join(tempDir, ".agents", "state", "cache.json"), "{}\n", "utf8");
    mkdirSync(join(tempDir, ".claude"), { recursive: true });
    writeFileSync(join(tempDir, ".claude", "settings.json"), "{}\n", "utf8");
    commitAll(tempDir, "mixed agents");
    const result = evaluateAgentFilesGuard(tempDir);
    assert.ok(!result.trackedViolations.includes(".agents/skills/lint/SKILL.md"));
    assert.ok(!result.trackedViolations.includes("nested/.agents/skills/x/SKILL.md"));
    assert.ok(result.trackedViolations.includes(".agents/state/cache.json"));
    assert.ok(result.trackedViolations.includes(".claude/settings.json"));
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

void test("honours allow file opt-in with reason", { timeout: 30_000 }, async () => {
  const { evaluateAgentFilesGuard } = await import("./agent-files-guard.ts");
  const tempDir = createGuardFixture("agent-guard-optin-");
  try {
    writeFileSync(join(tempDir, ".mcp.json"), "{}\n", "utf8");
    writeFileSync(
      join(tempDir, ".github", "agent-files.allow"),
      ".mcp.json # reason: committed MCP server list for the team\n",
      "utf8",
    );
    commitAll(tempDir, "opted mcp");
    const result = evaluateAgentFilesGuard(tempDir);
    assert.equal(result.trackedViolations.length, 0);
    assert.equal(result.allowFileIssues.length, 0);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

void test("AGENTS.md and ordinary dotfiles are not flagged", { timeout: 30_000 }, async () => {
  const { evaluateAgentFilesGuard } = await import("./agent-files-guard.ts");
  const tempDir = createGuardFixture("agent-guard-ok-");
  try {
    writeFileSync(join(tempDir, "AGENTS.md"), "# agents\n", "utf8");
    writeFileSync(join(tempDir, ".nvmrc"), "24\n", "utf8");
    commitAll(tempDir, "allowed files");
    const result = evaluateAgentFilesGuard(tempDir);
    assert.deepEqual(result.trackedViolations, []);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

void test("runAgentFilesGuardCliEntry returns 1 for invalid allow file", { timeout: 30_000 }, async () => {
  const { runAgentFilesGuardCliEntry } = await import("./agent-files-guard.ts");
  const tempDir = createGuardFixture("agent-guard-cli-");
  const modulePath = join(tempDir, guardScriptRelativePath);
  mkdirSync(join(tempDir, ".github", "scripts"), { recursive: true });
  cpSync(join(toolingRoot, "scripts", "agent-files-guard.ts"), modulePath);
  const moduleUrl = pathToFileURL(modulePath).href;
  try {
    writeFileSync(join(tempDir, ".github", "agent-files.allow"), ".mcp.json\n", "utf8");
    commitAll(tempDir, "bad allow");
    assert.equal(
      runAgentFilesGuardCliEntry(moduleUrl),
      1,
    );
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});