import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import test from "node:test";

const toolingRoot = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const git = process.env.EXACT_DEPS_GIT_PATH ?? "git";

function seedRepo(dir: string, files: Record<string, string>): void {
  execFileSync(git, ["init"], { cwd: dir, stdio: "pipe" });
  execFileSync(git, ["config", "user.email", "t@test.invalid"], { cwd: dir, stdio: "pipe" });
  execFileSync(git, ["config", "user.name", "t"], { cwd: dir, stdio: "pipe" });
  for (const [rel, body] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, body, "utf8");
    execFileSync(git, ["add", rel], { cwd: dir, stdio: "pipe" });
  }
  execFileSync(git, ["commit", "-m", "init"], { cwd: dir, stdio: "pipe" });
}

void test("isExactInstallSpecifier", async () => {
  const { isExactInstallSpecifier } = await import("./check-exact-dependencies.ts");
  assert.equal(isExactInstallSpecifier("4.17.21"), true);
  assert.equal(isExactInstallSpecifier("^1.0.0"), false);
  assert.equal(isExactInstallSpecifier("file:../lib"), true);
  assert.equal(isExactInstallSpecifier("npm:lodash@4.17.21"), true);
  assert.equal(isExactInstallSpecifier("npm:lodash@^4.0.0"), false);
});

void test("npm: exact deps and save-exact", async () => {
  const { checkExactDependencies } = await import("./check-exact-dependencies.ts");
  const okDir = mkdtempSync(join(tmpdir(), "exact-npm-ok-"));
  const badDir = mkdtempSync(join(tmpdir(), "exact-npm-bad-"));
  try {
    seedRepo(okDir, {
      "package.json": JSON.stringify({ dependencies: { a: "1.0.0" } }),
      ".npmrc": "save-exact=true\n",
    });
    assert.deepEqual(checkExactDependencies(okDir, "npm"), []);
    seedRepo(badDir, {
      "package.json": JSON.stringify({ dependencies: { a: "^1.0.0" } }),
    });
    const bad = checkExactDependencies(badDir, "npm");
    assert.ok(bad.some((line) => line.includes("dependencies.a")));
    assert.ok(bad.some((line) => line.includes(".npmrc")));
  } finally {
    rmSync(okDir, { recursive: true, force: true });
    rmSync(badDir, { recursive: true, force: true });
  }
});

void test("bun: bunfig in project root fallback", async () => {
  const { checkExactDependencies } = await import("./check-exact-dependencies.ts");
  const dir = mkdtempSync(join(tmpdir(), "exact-bun-"));
  try {
    seedRepo(dir, {
      "package.json": JSON.stringify({ name: "root", private: true }),
      "pkg/package.json": JSON.stringify({ name: "pkg", private: true }),
      "pkg/bunfig.toml": "[install]\nexact = true\n",
    });
    assert.ok(checkExactDependencies(dir, "bun").some((line) => line.includes("bunfig")));
    assert.deepEqual(checkExactDependencies(dir, "bun", "pkg"), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test("gate passes on this repository (npm)", () => {
  const out = execFileSync(
    process.execPath,
    ["--experimental-strip-types", join(toolingRoot, "scripts/check-exact-dependencies.ts")],
    {
      cwd: join(toolingRoot, "..", ".github"),
      encoding: "utf8",
      env: { ...process.env, PACKAGE_MANAGER: "npm" },
    },
  );
  assert.match(out, /Exact dependency versions OK/);
});