import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import test from "node:test";

const toolingRoot = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const gitExecutable = process.env.EXACT_DEPS_GIT_PATH ?? "git";

function initGitRepo(directory: string): void {
  execFileSync(gitExecutable, ["init"], { cwd: directory, stdio: "pipe" });
  execFileSync(gitExecutable, ["config", "user.email", "exact-deps@test.invalid"], {
    cwd: directory,
    stdio: "pipe",
  });
  execFileSync(gitExecutable, ["config", "user.name", "exact-deps"], {
    cwd: directory,
    stdio: "pipe",
  });
}

function writeAndTrack(dir: string, relativePath: string, content: string): void {
  const absolute = join(dir, relativePath);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content, "utf8");
  execFileSync(gitExecutable, ["add", relativePath], { cwd: dir, stdio: "pipe" });
}

void test("specifierLooksLikeRange flags common range forms", async () => {
  const { specifierLooksLikeRange } = await import("./check-exact-dependencies.ts");
  assert.equal(specifierLooksLikeRange("1.2.3"), false);
  assert.equal(specifierLooksLikeRange("^1.2.3"), true);
  assert.equal(specifierLooksLikeRange("~2.0.0"), true);
  assert.equal(specifierLooksLikeRange(">=1.0.0"), true);
  assert.equal(specifierLooksLikeRange("*"), true);
  assert.equal(specifierLooksLikeRange("1.x"), true);
});

void test("checkExactDependencies passes with exact deps and npmrc", async () => {
  const { checkExactDependencies } = await import("./check-exact-dependencies.ts");
  const dir = mkdtempSync(join(tmpdir(), "exact-deps-pass-"));
  try {
    initGitRepo(dir);
    writeAndTrack(
      dir,
      "package.json",
      JSON.stringify({ dependencies: { lodash: "4.17.21" } }),
    );
    writeAndTrack(dir, ".npmrc", "save-exact=true\n");
    execFileSync(gitExecutable, ["commit", "-m", "init"], { cwd: dir, stdio: "pipe" });
    const violations = checkExactDependencies({ repoRoot: dir, packageManager: "npm" });
    assert.equal(violations.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test("checkExactDependencies fails on caret range and missing npmrc", async () => {
  const { checkExactDependencies } = await import("./check-exact-dependencies.ts");
  const dir = mkdtempSync(join(tmpdir(), "exact-deps-fail-"));
  try {
    initGitRepo(dir);
    writeAndTrack(
      dir,
      "package.json",
      JSON.stringify({ devDependencies: { chalk: "^5.0.0" } }),
    );
    execFileSync(gitExecutable, ["commit", "-m", "init"], { cwd: dir, stdio: "pipe" });
    const violations = checkExactDependencies({ repoRoot: dir, packageManager: "npm" });
    assert.ok(violations.some((entry) => entry.message.includes("chalk")));
    assert.ok(violations.some((entry) => entry.path === ".npmrc"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test("checkExactDependencies requires bunfig exact for bun", async () => {
  const { checkExactDependencies } = await import("./check-exact-dependencies.ts");
  const dir = mkdtempSync(join(tmpdir(), "exact-deps-bun-"));
  try {
    initGitRepo(dir);
    writeAndTrack(dir, "package.json", JSON.stringify({ name: "x", private: true }));
    execFileSync(gitExecutable, ["commit", "-m", "init"], { cwd: dir, stdio: "pipe" });
    let violations = checkExactDependencies({ repoRoot: dir, packageManager: "bun" });
    assert.ok(violations.some((entry) => entry.path === "bunfig.toml"));
    writeAndTrack(dir, "bunfig.toml", "[install]\nexact = true\n");
    execFileSync(gitExecutable, ["commit", "-m", "bunfig"], { cwd: dir, stdio: "pipe" });
    violations = checkExactDependencies({ repoRoot: dir, packageManager: "bun" });
    assert.equal(violations.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test("listPackageJsonPaths skips node_modules", async () => {
  const { listPackageJsonPaths } = await import("./check-exact-dependencies.ts");
  const paths = listPackageJsonPaths("/repo", [
    "package.json",
    "node_modules/foo/package.json",
    "packages/a/package.json",
  ]);
  assert.deepEqual(paths, ["/repo/package.json", "/repo/packages/a/package.json"]);
});

void test("resolveCheckRepoRoot uses cwd for vendored reusables-pm checkout", async () => {
  const { resolveCheckRepoRoot } = await import("./check-exact-dependencies.ts");
  const caller = "/work/caller";
  const moduleUrl = pathToFileURL("/work/caller/reusables-pm/.github/scripts/check-exact-dependencies.ts")
    .href;
  assert.equal(resolveCheckRepoRoot(moduleUrl, caller), caller);
});

void test("exact dependency gate passes on this repository with npm", () => {
  const repoRoot = join(toolingRoot, "..");
  const output = execFileSync(
    process.execPath,
    ["--experimental-strip-types", join(toolingRoot, "scripts/check-exact-dependencies.ts")],
    {
      cwd: join(repoRoot, ".github"),
      encoding: "utf8",
      env: { ...process.env, PACKAGE_MANAGER: "npm" },
    },
  );
  assert.match(output, /Exact dependency versions OK/);
});