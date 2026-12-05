import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEPENDABOT_LOGIN,
  RELEASE_BOT_LOGIN,
  dependabotGroupedUpdatesEligible,
  dependabotUpdateEligible,
  evaluateDependabotUpdateEligibility,
  isTrustedHumanAuthor,
  parseDependabotUpdatedDependenciesJson,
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
    dependabotUpdatedDependenciesJson: "",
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

void test("evaluateDependabotUpdateEligibility single patch and minor", () => {
  assert.deepEqual(
    evaluateDependabotUpdateEligibility("version-update:semver-patch", "", ""),
    { eligible: true },
  );
  assert.deepEqual(
    evaluateDependabotUpdateEligibility("version-update:semver-minor", "", ""),
    { eligible: true },
  );
});

void test("evaluateDependabotUpdateEligibility rejects single major", () => {
  const major = evaluateDependabotUpdateEligibility("version-update:semver-major", "", "");
  assert.equal(major.eligible, false);
  if (major.eligible) {
    assert.fail("expected major to be ineligible");
  }
  assert.match(major.reason, /semver-major/);
});

void test("evaluateDependabotUpdateEligibility grouped patch and minor", () => {
  const json = JSON.stringify([
    { dependencyName: "@fast-check/vitest", updateType: "version-update:semver-minor" },
    { dependencyName: "lodash", updateType: "version-update:semver-patch" },
  ]);
  assert.deepEqual(
    evaluateDependabotUpdateEligibility("", "dev-dependencies", json),
    { eligible: true },
  );
});

void test("evaluateDependabotUpdateEligibility grouped major rejected", () => {
  const json = JSON.stringify([
    { dependencyName: "lodash", updateType: "version-update:semver-patch" },
    { dependencyName: "express", updateType: "version-update:semver-major" },
  ]);
  const result = evaluateDependabotUpdateEligibility("", "dev-dependencies", json);
  assert.equal(result.eligible, false);
  if (result.eligible) {
    assert.fail("expected group with major to be ineligible");
  }
  assert.match(result.reason, /express/);
  assert.match(result.reason, /semver-major/);
});

void test("evaluateDependabotUpdateEligibility rejects empty or malformed JSON", () => {
  assert.equal(
    evaluateDependabotUpdateEligibility("", "dev-dependencies", "").eligible,
    false,
  );
  assert.equal(
    evaluateDependabotUpdateEligibility("", "dev-dependencies", "not-json").eligible,
    false,
  );
  assert.equal(
    evaluateDependabotUpdateEligibility("", "dev-dependencies", "{}").eligible,
    false,
  );
  const emptyArray = dependabotGroupedUpdatesEligible([]);
  assert.equal(emptyArray.eligible, false);
  const unknownType = dependabotGroupedUpdatesEligible([
    { dependencyName: "weird-pkg", updateType: "version-update:semver-unknown" },
  ]);
  assert.equal(unknownType.eligible, false);
  if (!unknownType.eligible) {
    assert.match(unknownType.reason, /weird-pkg/);
  }
  const missingType = dependabotGroupedUpdatesEligible([
    { dependencyName: "null-type-pkg", updateType: null },
  ]);
  assert.equal(missingType.eligible, false);
  assert.equal(parseDependabotUpdatedDependenciesJson("[]")?.length, 0);
});

void test("parseDependabotUpdatedDependenciesJson rejects wrongly typed dependency fields", () => {
  assert.equal(parseDependabotUpdatedDependenciesJson('[{"dependencyName":123}]'), null);
  assert.equal(parseDependabotUpdatedDependenciesJson('[{"updateType":1}]'), null);
  assert.equal(
    evaluateDependabotUpdateEligibility("", "dev-dependencies", '[{"dependencyName":123}]')
      .eligible,
    false,
  );
  assert.equal(
    evaluateDependabotUpdateEligibility(
      "",
      "dev-dependencies",
      '[{"dependencyName":"pkg","updateType":99}]',
    ).eligible,
    false,
  );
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

void test("evaluateEligibility grouped dependabot via JSON when update-type empty", () => {
  const json = JSON.stringify([
    { dependencyName: "pkg-a", updateType: "version-update:semver-patch" },
  ]);
  assert.equal(
    evaluateEligibility(
      baseCfg({
        dependabotUpdateType: "",
        dependabotDependencyGroup: "dev-dependencies",
        dependabotUpdatedDependenciesJson: json,
      }),
    ).eligible,
    true,
  );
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