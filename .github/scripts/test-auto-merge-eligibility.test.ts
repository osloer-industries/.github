import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEPENDABOT_LOGIN,
  RELEASE_BOT_LOGIN,
  dependabotUpdateEligible,
  isTrustedHumanAuthor,
  patchTouchesOnlyVersionField,
  releasePrFilesEligible,
  releasePrFilenameAllowed,
} from "./auto-merge-eligibility.ts";
import {
  ciPassedSuccessfulOnHead,
  evaluateEligibility,
  hasQualifyingApproval,
  type AutoMergeEnv,
} from "./auto-merge.ts";

function baseCfg(overrides: Partial<AutoMergeEnv> = {}): AutoMergeEnv {
  return {
    allowDependabot: true,
    allowReleasePrs: true,
    allowHumanPrs: true,
    authorLogin: DEPENDABOT_LOGIN,
    headRef: "dependabot/npm_and_yarn-foo-1.2.3",
    headSha: "sha",
    mergeMethod: "squash",
    prNumber: 1,
    repository: "osloer-industries/example",
    dependabotUpdateType: "version-update:semver-patch",
    dependabotDependencyGroup: "",
    prBody: "",
    token: "token",
    checksReadToken: "checks-token",
    ...overrides,
  };
}

void test("dependabot update type eligibility", () => {
  assert.equal(dependabotUpdateEligible("version-update:semver-patch", ""), true);
  assert.equal(dependabotUpdateEligible("version-update:semver-minor", ""), true);
  assert.equal(dependabotUpdateEligible("version-update:semver-major", ""), false);
  assert.equal(dependabotUpdateEligible("version-update:semver-major", "osloer-reusables"), false);
  assert.equal(dependabotUpdateEligible("", "dev-dependencies"), false);
});

void test("release PR filename allowlist", () => {
  assert.equal(releasePrFilenameAllowed("CHANGELOG.md"), true);
  assert.equal(releasePrFilenameAllowed("packages/foo/CHANGELOG.md"), true);
  assert.equal(releasePrFilenameAllowed("README.md"), false);
});

void test("package.json patch version-only", () => {
  assert.equal(
    patchTouchesOnlyVersionField(`@@\n-"version": "1.0.0"\n+"version": "1.0.1"`),
    true,
  );
  assert.equal(patchTouchesOnlyVersionField(`@@\n+"description": "x"`), false);
});

void test("releasePrFilesEligible", () => {
  assert.equal(
    releasePrFilesEligible([
      { filename: "CHANGELOG.md" },
      { filename: "package.json", patch: '+  "version": "1.0.1",' },
    ]),
    true,
  );
  assert.equal(releasePrFilesEligible([{ filename: "src/index.ts" }]), false);
});

void test("evaluateEligibility for authors", () => {
  assert.equal(evaluateEligibility(baseCfg()).eligible, true);
  assert.equal(
    evaluateEligibility(
      baseCfg({ dependabotUpdateType: "version-update:semver-major" }),
    ).eligible,
    false,
  );
  assert.equal(
    evaluateEligibility(
      baseCfg({
        authorLogin: RELEASE_BOT_LOGIN,
        headRef: "release-please--branches--main",
        dependabotUpdateType: "",
      }),
    ).eligible,
    true,
  );
  assert.equal(
    evaluateEligibility(
      baseCfg({
        authorLogin: RELEASE_BOT_LOGIN,
        headRef: "feature/foo",
      }),
    ).eligible,
    false,
  );
  assert.equal(
    evaluateEligibility(
      baseCfg({ authorLogin: "tn819", headRef: "cursor/foo" }),
    ).eligible,
    true,
  );
  assert.equal(
    evaluateEligibility(
      baseCfg({ authorLogin: "tn819", allowHumanPrs: false }),
    ).eligible,
    false,
  );
});

void test("trusted human author login", () => {
  assert.equal(isTrustedHumanAuthor("tn819"), true);
  assert.equal(isTrustedHumanAuthor("other"), false);
});

void test("qualifying approval requires osloer-reviewer", () => {
  assert.equal(
    hasQualifyingApproval([
      { user: { login: "greptile-apps[bot]" }, state: "APPROVED" },
    ]),
    false,
  );
  assert.equal(
    hasQualifyingApproval([
      { user: { login: "osloer-reviewer[bot]" }, state: "APPROVED" },
    ]),
    true,
  );
  assert.equal(
    hasQualifyingApproval([
      { user: { login: "osloer-reviewer[bot]" }, state: "APPROVED" },
      { user: { login: "osloer-reviewer[bot]" }, state: "CHANGES_REQUESTED" },
    ]),
    false,
  );
});

void test("ciPassedSuccessfulOnHead matches ci-passed conclusion", () => {
  assert.equal(
    ciPassedSuccessfulOnHead([
      { name: "ci-passed", status: "completed", conclusion: "success" },
    ]),
    true,
  );
  assert.equal(
    ciPassedSuccessfulOnHead([
      { name: "CI / ci-passed", status: "completed", conclusion: "success" },
    ]),
    true,
  );
  assert.equal(
    ciPassedSuccessfulOnHead([
      { name: "ci-passed", status: "completed", conclusion: "failure" },
    ]),
    false,
  );
});