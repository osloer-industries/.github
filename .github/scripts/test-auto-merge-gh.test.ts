import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { DEPENDABOT_LOGIN, RELEASE_BOT_LOGIN } from "./auto-merge-eligibility.ts";
import {
  ghEnv,
  runAutoMerge,
  setGhInvokerForTests,
  type AutoMergeEnv,
  type GhInvoker,
} from "./auto-merge.ts";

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

const RELEASE_MANIFEST_PATCH = `@@
-  ".": "1.0.0"
+  ".": "1.0.1"
`;

function baseBehaviorCfg(overrides: Partial<AutoMergeEnv> = {}): AutoMergeEnv {
  return {
    allowDependabot: true,
    allowReleasePrs: true,
    allowHumanPrs: false,
    authorLogin: DEPENDABOT_LOGIN,
    headRef: "dependabot/npm_and_yarn-foo-1.0.1",
    headSha: "abc123",
    mergeMethod: "squash",
    prNumber: 42,
    repository: "osloer-industries/demo",
    dependabotUpdateType: "version-update:semver-patch",
    dependabotDependencyGroup: "",
    dependabotUpdatedDependenciesJson: "",
    prBody: "",
    token: "app-token",
    checksReadToken: "checks-token",
    ...overrides,
  };
}

function createRecordingGhInvoker(
  options: { releaseFilesJson?: string } = {},
): { calls: string[][]; invoker: GhInvoker } {
  const calls: string[][] = [];
  const releaseFilesJson =
    options.releaseFilesJson ??
    JSON.stringify([
      { filename: "CHANGELOG.md" },
      {
        filename: ".release-please-manifest.json",
        patch: RELEASE_MANIFEST_PATCH,
      },
    ]);

  const invoker: GhInvoker = (args) => {
    calls.push([...args]);
    const subcommand = args[0];
    const target = args[1] ?? "";

    if (subcommand === "api") {
      if (target.includes("/files")) {
        return { ok: true, stdout: releaseFilesJson, stderr: "", status: 0 };
      }
      if (target.includes("/reviews")) {
        return { ok: true, stdout: "[]", stderr: "", status: 0 };
      }
      if (target.includes("/labels")) {
        return { ok: true, stdout: "", stderr: "", status: 0 };
      }
    }

    if (subcommand === "pr" && target === "view") {
      return {
        ok: true,
        stdout: JSON.stringify({ autoMergeRequest: null }),
        stderr: "",
        status: 0,
      };
    }
    if (subcommand === "pr" && target === "merge") {
      return { ok: true, stdout: "", stderr: "", status: 0 };
    }
    if (subcommand === "pr" && target === "review") {
      return { ok: true, stdout: "", stderr: "", status: 0 };
    }

    return {
      ok: false,
      stdout: "",
      stderr: `unmocked gh argv: ${JSON.stringify(args)}`,
      status: 1,
    };
  };

  return { calls, invoker };
}

function hasApproveReview(calls: string[][]): boolean {
  return calls.some(
    (args) => args[0] === "pr" && args[1] === "review" && args.includes("--approve"),
  );
}

function hasEnableAutoMerge(calls: string[][]): boolean {
  return calls.some(
    (args) => args[0] === "pr" && args[1] === "merge" && args.includes("--auto"),
  );
}

afterEach(() => {
  setGhInvokerForTests(undefined);
});

void test("eligible release PRs enable auto-merge without approval", () => {
  const { calls, invoker } = createRecordingGhInvoker();
  setGhInvokerForTests(invoker);

  runAutoMerge(
    baseBehaviorCfg({
      authorLogin: RELEASE_BOT_LOGIN,
      headRef: "release-please--branches--main",
      dependabotUpdateType: "",
    }),
  );

  assert.equal(hasApproveReview(calls), false);
  assert.equal(hasEnableAutoMerge(calls), true);
});

void test("eligible Dependabot PRs are approved before auto-merge is enabled", () => {
  const { calls, invoker } = createRecordingGhInvoker();
  setGhInvokerForTests(invoker);

  runAutoMerge(baseBehaviorCfg());

  assert.equal(hasApproveReview(calls), true);
  assert.equal(hasEnableAutoMerge(calls), true);
});