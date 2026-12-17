import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const toolingRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const gitExecutable = process.env.NO_CLAUDE_GIT_PATH ?? "git";
const checkScriptFromToolingRoot = "scripts/check-no-claude-md.ts";
const checkNoClaudeMdRelativePath = ".github/scripts/check-no-claude-md.ts";
const nodeArgs = ["--experimental-strip-types", checkScriptFromToolingRoot];
const claudeInstructionPath = "CLAUDE.md";

function initGitRepo(directory: string): void {
  execFileSync(gitExecutable, ["init"], { cwd: directory, stdio: "pipe" });
  execFileSync(gitExecutable, ["config", "user.email", "agent@example.com"], {
    cwd: directory,
    stdio: "pipe",
  });
  execFileSync(gitExecutable, ["config", "user.name", "Agent"], { cwd: directory, stdio: "pipe" });
}

function mkdirScriptsAndCopyCheck(tempDir: string): void {
  mkdirSync(join(tempDir, ".github", "scripts"), { recursive: true });
  cpSync(
    join(toolingRoot, "scripts/check-no-claude-md.ts"),
    join(tempDir, checkNoClaudeMdRelativePath),
  );
}

function createNoClaudeFixture(prefix: string): string {
  const tempDir = mkdtempSync(join(tmpdir(), prefix));
  mkdirScriptsAndCopyCheck(tempDir);
  initGitRepo(tempDir);
  execFileSync(gitExecutable, ["add", "."], { cwd: tempDir, stdio: "pipe" });
  execFileSync(gitExecutable, ["commit", "-m", "init"], { cwd: tempDir, stdio: "pipe" });
  return tempDir;
}

void test("findForbiddenTrackedInstructionFiles detects CLAUDE.md", async () => {
  const { findForbiddenTrackedInstructionFiles } = await import("./check-no-claude-md.ts");
  assert.deepEqual(findForbiddenTrackedInstructionFiles(["README.md"]), []);
  assert.deepEqual(findForbiddenTrackedInstructionFiles([claudeInstructionPath, "AGENTS.md"]), [
    claudeInstructionPath,
  ]);
});

void test("check-no-claude-md passes on this repository", () => {
  const output = execFileSync(process.execPath, nodeArgs, {
    cwd: toolingRoot,
    encoding: "utf8",
  });
  assert.match(output, /ADR 0002 OK/);
});

void test("runNoClaudeMdCliEntry returns 1 when CLAUDE.md is tracked", { timeout: 30_000 }, async () => {
  const { runNoClaudeMdCliEntry } = await import("./check-no-claude-md.ts");
  const tempDir = createNoClaudeFixture("no-claude-entry-");
  const moduleUrl = pathToFileURL(join(tempDir, checkNoClaudeMdRelativePath)).href;
  try {
    writeFileSync(join(tempDir, claudeInstructionPath), "@AGENTS.md\n", "utf8");
    execFileSync(gitExecutable, ["add", claudeInstructionPath], { cwd: tempDir, stdio: "pipe" });
    execFileSync(gitExecutable, ["commit", "-m", "claude"], { cwd: tempDir, stdio: "pipe" });
    assert.equal(runNoClaudeMdCliEntry(moduleUrl), 1);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

void test("isDirectExecution matches only the module argv entry", async () => {
  const { isDirectExecution } = await import("./check-no-claude-md.ts");
  const modulePath = join(toolingRoot, checkScriptFromToolingRoot);
  const moduleUrl = pathToFileURL(modulePath).href;
  assert.equal(isDirectExecution(moduleUrl, modulePath), true);
  assert.equal(isDirectExecution(moduleUrl, undefined), false);
});