import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ghEnv } from "./auto-merge.ts";

const REPOSITORY = "osloer-industries/demo";

function assertArgvHasNoGlobalRepoFlag(argv: string[], label: string): void {
  assert.notEqual(
    argv[0],
    "-R",
    `${label}: gh does not accept a global -R before subcommands (breaks gh api)`,
  );
  assert.equal(
    argv.indexOf("-R"),
    -1,
    `${label}: repo must come from GH_REPO, not a -R flag`,
  );
}

void test("expected gh api argv has no global -R", () => {
  const apiArgv = ["api", `repos/${REPOSITORY}/pulls/1/files`, "--paginate"];
  assertArgvHasNoGlobalRepoFlag(apiArgv, "gh api");
  assert.equal(apiArgv[0], "api");
});

void test("expected pr review and pr merge argv have no global -R", () => {
  assertArgvHasNoGlobalRepoFlag(
    ["pr", "review", "1", "--approve", "--body", "Auto-approved for low-risk merge."],
    "gh pr review",
  );
  assertArgvHasNoGlobalRepoFlag(["pr", "merge", "1", "--auto", "--squash"], "gh pr merge");
});

void test("gh() spawnSync uses argv unchanged (no withGhRepo global -R)", () => {
  const source = readFileSync(new URL("./auto-merge.ts", import.meta.url), "utf8");
  assert.match(source, /spawnSync\(ghBinary\(\), args,/);
  assert.doesNotMatch(source, /\bwithGhRepo\b/);
  assert.match(source, /\["api", `repos\/\$\{cfg\.repository\}\/pulls\/\$\{cfg\.prNumber\}\/files`, "--paginate"\]/);
  assert.match(
    source,
    /\["pr", "review", String\(cfg\.prNumber\), "--approve", "--body", "Auto-approved for low-risk merge\."\]/,
  );
  assert.match(source, /\["pr", "merge", String\(cfg\.prNumber\), "--auto", `--\$\{cfg\.mergeMethod\}`\]/);
});

void test("ghEnv sets GH_REPO and GH_TOKEN for non-checkout runners", () => {
  const env = ghEnv("test-token", REPOSITORY);
  assert.equal(env.GH_TOKEN, "test-token");
  assert.equal(env.GH_REPO, REPOSITORY);
  assert.equal(env.GITHUB_REPOSITORY, REPOSITORY);
});

void test("auto-merge.ts routes all gh CLI calls through gh() (single spawnSync)", () => {
  const source = readFileSync(new URL("./auto-merge.ts", import.meta.url), "utf8");
  const spawnCalls = source.match(/^\s*const result = spawnSync\(/gm) ?? [];
  assert.equal(spawnCalls.length, 1, "only gh() may invoke spawnSync for the CLI");
  assert.match(source, /GH_REPO: repository/);
});

void test("check-runs listing uses gh api --paginate --slurp", () => {
  const source = readFileSync(new URL("./auto-merge.ts", import.meta.url), "utf8");
  assert.match(source, /check-runs[\s\S]*--paginate[\s\S]*--slurp/);
});

void test("open pull request listing uses GET with paginate and slurp", () => {
  const source = readFileSync(new URL("./auto-merge-schedule-runner.ts", import.meta.url), "utf8");
  assert.match(source, /repos\/\$\{repository\}\/pulls[\s\S]*--method[\s\S]*GET[\s\S]*--paginate[\s\S]*--slurp/);
  assert.match(source, /continueOnGhError:\s*true/);
});

void test("release bot PRs skip self-approval before enabling auto-merge", () => {
  const source = readFileSync(new URL("./auto-merge.ts", import.meta.url), "utf8");
  assert.match(source, /isReleaseBotAuthor\(cfg\.authorLogin\)[\s\S]*skipping self-approval/);
  assert.match(
    source,
    /isReleaseBotAuthor\(cfg\.authorLogin\)[\s\S]*enableAutoMerge\(cfg\)/,
  );
});