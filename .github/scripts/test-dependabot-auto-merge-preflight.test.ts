import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessDependabotPullRequest,
  dependabotCommitsTrustworthy,
  dependabotUpdatedDependenciesFromCommits,
  dependabotUpdatedDependenciesJsonFromCommits,
  parseDependabotCommitMetadata,
  semverLevelsInMessage,
} from "./dependabot-auto-merge-preflight.ts";
import { evaluateDependabotUpdateEligibility } from "./auto-merge-eligibility.ts";

void test("dependabotCommitsTrustworthy rejects mixed authors", () => {
  const mixed = dependabotCommitsTrustworthy([
    { author: { login: "dependabot[bot]" } },
    { author: { login: "tn819" } },
  ]);
  assert.equal(mixed.proceed, false);
  if (mixed.proceed) {
    assert.fail("expected mixed-author refusal");
  }
  assert.match(mixed.reason, /tn819/);
});

void test("dependabotCommitsTrustworthy accepts dependabot-only commits", () => {
  assert.deepEqual(
    dependabotCommitsTrustworthy([
      {
        author: { login: "dependabot[bot]" },
        committer: { login: "dependabot[bot]" },
        commit: { verification: { verified: true, reason: "valid" } },
      },
    ]),
    { proceed: true },
  );
});

void test("dependabotCommitsTrustworthy accepts verified web-flow committer for dependabot author", () => {
  assert.deepEqual(
    dependabotCommitsTrustworthy([
      {
        author: { login: "dependabot[bot]" },
        committer: { login: "web-flow" },
        commit: { verification: { verified: true, reason: "valid" } },
      },
    ]),
    { proceed: true },
  );
});

void test("dependabotCommitsTrustworthy rejects unverified web-flow committer", () => {
  const unverified = dependabotCommitsTrustworthy([
    {
      author: { login: "dependabot[bot]" },
      committer: { login: "web-flow" },
      commit: { verification: { verified: false, reason: "unsigned" } },
    },
  ]);
  assert.equal(unverified.proceed, false);
  if (unverified.proceed) {
    assert.fail("expected unverified web-flow refusal");
  }
  assert.match(unverified.reason, /verified signature/i);
});

void test("dependabotCommitsTrustworthy rejects web-flow committer with missing verification", () => {
  const missing = dependabotCommitsTrustworthy([
    {
      author: { login: "dependabot[bot]" },
      committer: { login: "web-flow" },
      commit: { message: "bump" },
    },
  ]);
  assert.equal(missing.proceed, false);
  if (missing.proceed) {
    assert.fail("expected web-flow without verification refusal");
  }
  assert.match(missing.reason, /verified signature/i);
});

void test("dependabotCommitsTrustworthy rejects web-flow committer with non-dependabot author", () => {
  const mixed = dependabotCommitsTrustworthy([
    {
      author: { login: "tn819" },
      committer: { login: "web-flow" },
      commit: { verification: { verified: true, reason: "valid" } },
    },
  ]);
  assert.equal(mixed.proceed, false);
  if (mixed.proceed) {
    assert.fail("expected non-dependabot author refusal");
  }
  assert.match(mixed.reason, /tn819/);
});

void test("dependabotCommitsTrustworthy rejects other verified non-dependabot committers", () => {
  const bot = dependabotCommitsTrustworthy([
    {
      author: { login: "dependabot[bot]" },
      committer: { login: "osloer-reviewer[bot]" },
      commit: { verification: { verified: true, reason: "valid" } },
    },
  ]);
  assert.equal(bot.proceed, false);
  if (bot.proceed) {
    assert.fail("expected non-dependabot committer refusal");
  }
  assert.match(bot.reason, /osloer-reviewer/);
  assert.match(bot.reason, /recommitted/i);
});

void test("dependabotCommitsTrustworthy rejects human recommitted dependabot commits", () => {
  const tampered = dependabotCommitsTrustworthy([
    {
      author: { login: "dependabot[bot]" },
      committer: { login: "tn819" },
      commit: { verification: { verified: false, reason: "unsigned" } },
    },
  ]);
  assert.equal(tampered.proceed, false);
  if (tampered.proceed) {
    assert.fail("expected tampered commit refusal");
  }
  assert.match(tampered.reason, /tn819/);
  assert.match(tampered.reason, /recommitted/i);
});

void test("dependabotCommitsTrustworthy rejects unsigned dependabot commits", () => {
  const unsigned = dependabotCommitsTrustworthy([
    {
      author: { login: "dependabot[bot]" },
      committer: { login: "dependabot[bot]" },
      commit: { verification: { verified: false, reason: "unsigned" } },
    },
  ]);
  assert.equal(unsigned.proceed, false);
  if (unsigned.proceed) {
    assert.fail("expected unsigned commit refusal");
  }
  assert.match(unsigned.reason, /verified Dependabot signature/i);
  assert.match(unsigned.reason, /unsigned/);
});

void test("parseDependabotCommitMetadata reads update type and group", () => {
  const message = `Bump lodash

version-update:semver-minor
dependency-group: dev-dependencies`;
  assert.deepEqual(parseDependabotCommitMetadata(message), {
    updateType: "version-update:semver-minor",
    dependencyGroup: "dev-dependencies",
  });
});

void test("parseDependabotCommitMetadata reads update-type label lines", () => {
  const message = `Bump lodash

update-type: version-update:semver-patch
dependency-group: dev-dependencies`;
  assert.deepEqual(parseDependabotCommitMetadata(message), {
    updateType: "version-update:semver-patch",
    dependencyGroup: "dev-dependencies",
  });
});

void test("semverLevelsInMessage detects grouped majors", () => {
  const message = `Bump deps

version-update:semver-patch
version-update:semver-major
dependency-group: dev-dependencies`;
  assert.ok(semverLevelsInMessage(message).has("major"));
});

void test("assessDependabotPullRequest flags major in grouped commits", () => {
  const result = assessDependabotPullRequest([
    {
      author: { login: "dependabot[bot]" },
      commit: {
        message: `Bump group

version-update:semver-patch
version-update:semver-major
dependency-group: dev-dependencies`,
      },
    },
  ]);
  assert.equal(result.proceed, true);
  assert.equal(result.updateType, "version-update:semver-major");
});

void test("dependabotUpdatedDependenciesFromCommits builds grouped eligibility JSON", () => {
  const json = dependabotUpdatedDependenciesJsonFromCommits([
    {
      author: { login: "dependabot[bot]" },
      commit: {
        message: `Bump the dev-dependencies group with 2 updates

version-update:semver-patch
version-update:semver-minor
dependency-group: dev-dependencies`,
      },
    },
  ]);
  assert.deepEqual(
    evaluateDependabotUpdateEligibility("", "dev-dependencies", json),
    { eligible: true },
  );
  const entries = dependabotUpdatedDependenciesFromCommits([
    {
      author: { login: "dependabot[bot]" },
      commit: {
        message: `Bump lodash from 4.17.20 to 4.17.21

version-update:semver-patch`,
      },
    },
  ]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.dependencyName, "lodash");
});

void test("assessDependabotPullRequest skips untrusted commits", () => {
  const result = assessDependabotPullRequest([
    {
      author: { login: "dependabot[bot]" },
      commit: { message: "version-update:semver-patch" },
    },
    { author: { login: "osloer-reviewer[bot]" } },
  ]);
  assert.equal(result.proceed, false);
  assert.equal(result.updateType, "");
});