import assert from "node:assert/strict";
import { test } from "node:test";
import type { PullRequestEventFields } from "./auto-merge-event-context.ts";
import {
  autoMergeEnvForPullRequest,
  parseOpenPullRequestEntries,
  runAutoMergeSchedule,
} from "./auto-merge-schedule-runner.ts";

void test("autoMergeEnvForPullRequest wires pull request fields", () => {
  const cfg = autoMergeEnvForPullRequest(
    {
      allowDependabot: true,
      allowReleasePrs: true,
      allowHumanPrs: false,
      authorLogin: "dependabot[bot]",
      headRef: "dependabot/foo",
      headSha: "deadbeef",
      mergeMethod: "squash",
      prNumber: 9,
      repository: "osloer-industries/demo",
      dependabotUpdateType: "version-update:semver-patch",
      dependabotDependencyGroup: "",
      prBody: "",
    },
    "app",
    "read",
  );
  assert.equal(cfg.prNumber, 9);
  assert.equal(cfg.token, "app");
  assert.equal(cfg.dependabotUpdateType, "version-update:semver-patch");
});

void test("runAutoMergeSchedule skips when ci-passed is not required", () => {
  let listed = false;
  process.env.GITHUB_APP_TOKEN = "app-token";
  process.env.GITHUB_TOKEN = "read-token";
  process.env.GITHUB_REPOSITORY = "osloer-industries/demo";
  process.env.ALLOW_DEPENDABOT = "true";
  process.env.ALLOW_RELEASE_PRS = "true";
  process.env.ALLOW_HUMAN_PRS = "true";
  process.env.MERGE_METHOD = "squash";

  runAutoMergeSchedule({
    listOpen: () => {
      listed = true;
      return [];
    },
    ciPassedRequired: () => false,
    contextsForRepo: () => [],
  });
  assert.equal(listed, false);
});

void test("parseOpenPullRequestEntries ignores drafts and invalid rows", () => {
  const fields = parseOpenPullRequestEntries([
    {
      number: 1,
      draft: false,
      body: "",
      user: { login: "dependabot[bot]" },
      head: { ref: "dependabot/x", sha: "abc" },
    },
    {
      number: 2,
      draft: true,
      body: "",
      user: { login: "dependabot[bot]" },
      head: { ref: "dependabot/y", sha: "def" },
    },
  ]);
  assert.equal(fields.length, 1);
  assert.equal(fields[0]?.number, 1);
});

void test("runAutoMergeSchedule calls listOpen when preflight passes", () => {
  let listed = false;
  const sample: PullRequestEventFields[] = [];
  process.env.GITHUB_APP_TOKEN = "app-token";
  process.env.GITHUB_TOKEN = "read-token";
  process.env.GITHUB_REPOSITORY = "osloer-industries/demo";
  process.env.ALLOW_DEPENDABOT = "false";
  process.env.ALLOW_RELEASE_PRS = "false";
  process.env.ALLOW_HUMAN_PRS = "false";
  process.env.MERGE_METHOD = "squash";

  runAutoMergeSchedule({
    listOpen: () => {
      listed = true;
      return sample;
    },
    ciPassedRequired: () => true,
    contextsForRepo: () => ["ci-passed"],
  });
  assert.equal(listed, true);
});