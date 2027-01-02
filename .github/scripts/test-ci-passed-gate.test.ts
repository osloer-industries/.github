import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  findNeedsFailures,
  isDocsOnlyCiScope,
  isWorkflowOnlyCiScope,
  parseNeedsJson,
  parseSonarZeroIssuesJobId,
  runCiPassedGate,
} from "./ci-passed-gate.ts";

void test("findNeedsFailures accepts success only by default", () => {
  assert.deepEqual(findNeedsFailures({ lint: { result: "success" } }), []);
  assert.deepEqual(findNeedsFailures({ lint: { result: "failure" } }), ["lint: failure"]);
  assert.deepEqual(findNeedsFailures({ lint: { result: "skipped" } }), ["lint: skipped"]);
  assert.deepEqual(findNeedsFailures({ lint: { result: "cancelled" } }), ["lint: cancelled"]);
  assert.deepEqual(findNeedsFailures({}), [
    "needs context has no jobs (misconfigured ci-passed gate)",
  ]);
});

void test("allows sonar-analyze skipped only on merge_group", () => {
  const needs = {
    "sonar-analyze": { result: "skipped" },
    quality: { result: "success" },
  };
  assert.deepEqual(findNeedsFailures(needs, "merge_group"), []);
  assert.deepEqual(findNeedsFailures(needs, "push"), ["sonar-analyze: skipped"]);
  assert.deepEqual(findNeedsFailures(needs, "pull_request"), ["sonar-analyze: skipped"]);
  assert.deepEqual(findNeedsFailures(needs, "schedule"), ["sonar-analyze: skipped"]);
});

void test("allows pr-why-section skipped on push", () => {
  const needs = {
    "pr-why-section": { result: "skipped" },
    ok: { result: "success" },
  };
  assert.deepEqual(findNeedsFailures(needs, "push"), []);
});

void test("rejects pr-why-section skipped on pull_request", () => {
  assert.deepEqual(
    findNeedsFailures({ "pr-why-section": { result: "skipped" } }, "pull_request"),
    ["pr-why-section: skipped"],
  );
});

void test("allows sonar-zero-open-issues skipped on push", () => {
  const needs = {
    "sonar-zero-open-issues": { result: "skipped" },
    quality: { result: "success" },
  };
  assert.deepEqual(findNeedsFailures(needs, "push"), []);
  assert.deepEqual(findNeedsFailures(needs, "schedule"), []);
});

void test("allows codeql skipped on draft pull_request when run-codeql is false", () => {
  const draftSkippedOk = {
    "ci-paths-scope": {
      result: "success",
      outputs: { "run-codeql": "false", "run-full-ci": "true" },
    },
    codeql: { result: "skipped" },
    quality: { result: "success" },
  };
  assert.deepEqual(findNeedsFailures(draftSkippedOk, "pull_request"), []);
});

void test("rejects codeql skipped on ready (non-draft) pull_request when run-codeql is true", () => {
  const readySkippedBad = {
    "ci-paths-scope": {
      result: "success",
      outputs: { "run-codeql": "true", "run-full-ci": "true" },
    },
    codeql: { result: "skipped" },
    quality: { result: "success" },
  };
  assert.deepEqual(findNeedsFailures(readySkippedBad, "pull_request"), ["codeql: skipped"]);
});

void test("allows codeql skipped on push when docs-only scope", () => {
  const needs = {
    "ci-paths-scope": {
      result: "success",
      outputs: { "run-full-ci": "false" },
    },
    codeql: { result: "skipped" },
    quality: { result: "success" },
  };
  assert.deepEqual(findNeedsFailures(needs, "push"), []);
});

void test("allows workflow-security skipped when workflows unchanged", () => {
  const needs = {
    "workflow-security": { result: "skipped" },
    quality: { result: "success" },
  };
  assert.deepEqual(findNeedsFailures(needs, "pull_request"), []);
  assert.deepEqual(findNeedsFailures(needs, "push"), []);
});

interface FleetAdoptionDocCase {
  label: string;
  eventName: string;
  scopeOutputs: Record<string, string>;
  expectedFailures: string[];
}

function isFleetAdoptionDocCase(value: unknown): value is FleetAdoptionDocCase {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value;
  const label = Reflect.get(record, "label");
  const eventName = Reflect.get(record, "eventName");
  const scopeOutputs = Reflect.get(record, "scopeOutputs");
  const expectedFailures = Reflect.get(record, "expectedFailures");
  if (typeof label !== "string" || typeof eventName !== "string") {
    return false;
  }
  if (typeof scopeOutputs !== "object" || scopeOutputs === null) {
    return false;
  }
  for (const outputValue of Object.values(scopeOutputs)) {
    if (typeof outputValue !== "string") {
      return false;
    }
  }
  if (!Array.isArray(expectedFailures) || !expectedFailures.every((entry) => typeof entry === "string")) {
    return false;
  }
  return true;
}

function loadFleetAdoptionDocCases(): FleetAdoptionDocCase[] {
  const raw = readFileSync(
    new URL("./fixtures/ci-passed-fleet-adoption-doc-cases.json", import.meta.url),
    "utf8",
  );
  const parsed: unknown = JSON.parse(raw);
  assert.ok(Array.isArray(parsed));
  const cases: FleetAdoptionDocCase[] = [];
  for (const entry of parsed) {
    assert.ok(isFleetAdoptionDocCase(entry));
    cases.push(entry);
  }
  return cases;
}

void test("fleet-adoption-doc skipped only when ci-paths-scope outputs explicitly opt out", () => {
  for (const { label, eventName, scopeOutputs, expectedFailures } of loadFleetAdoptionDocCases()) {
    const needs: Record<string, { result: string; outputs?: Record<string, string> }> = {
      "ci-paths-scope": { result: "success", outputs: scopeOutputs },
      "fleet-adoption-doc": { result: "skipped" },
    };
    if (expectedFailures.length === 0) {
      needs.quality = { result: "success" };
    }
    assert.deepEqual(findNeedsFailures(needs, eventName), expectedFailures, label);
  }
});

void test("allows upstream jobs skipped on docs-only scope", () => {
  const needs = {
    "ci-paths-scope": {
      result: "success",
      outputs: { "run-full-ci": "false" },
    },
    quality: { result: "skipped" },
    codeql: { result: "skipped" },
    "workflow-security": { result: "skipped" },
  };
  assert.deepEqual(findNeedsFailures(needs, "pull_request"), []);
  assert.equal(isDocsOnlyCiScope(needs, "ci-paths-scope"), true);
});

void test("docs-only scope still requires ci-paths-scope success", () => {
  const needs = {
    "ci-paths-scope": { result: "failure" },
    quality: { result: "skipped" },
  };
  assert.deepEqual(findNeedsFailures(needs, "pull_request"), [
    "ci-paths-scope: failure",
    "quality: skipped",
  ]);
});

void test("allows Sonar jobs skipped on workflow-only pull requests", () => {
  const needs = {
    "ci-paths-scope": {
      result: "success",
      outputs: {
        "run-full-ci": "true",
        "workflows-changed": "true",
        "product-code-changed": "false",
      },
    },
    "sonar-analyze": { result: "skipped" },
    "sonar-zero-open-issues": { result: "skipped" },
    quality: { result: "success" },
  };
  assert.equal(isWorkflowOnlyCiScope(needs, "ci-paths-scope"), true);
  assert.deepEqual(findNeedsFailures(needs, "pull_request"), []);
});

function noProductCodeNeeds(markdownOnly: string) {
  return {
    "ci-paths-scope": {
      result: "success",
      outputs: {
        "run-full-ci": "true",
        "workflows-changed": "false",
        "product-code-changed": "false",
        "markdown-only": markdownOnly,
      },
    },
    "sonar-analyze": { result: "skipped" },
    "sonar-zero-open-issues": { result: "skipped" },
    quality: { result: "success" },
  };
}

void test("allows Sonar jobs skipped on Markdown-only pull requests, and only then", () => {
  assert.deepEqual(findNeedsFailures(noProductCodeNeeds("true"), "pull_request"), []);
  assert.deepEqual(findNeedsFailures(noProductCodeNeeds("false"), "pull_request"), [
    "sonar-analyze: skipped",
    "sonar-zero-open-issues: skipped",
  ]);
  assert.deepEqual(findNeedsFailures(noProductCodeNeeds("true"), "push"), ["sonar-analyze: skipped"]);
  assert.deepEqual(
    findNeedsFailures({ ...noProductCodeNeeds("true"), quality: { result: "skipped" } }, "pull_request"),
    ["quality: skipped"],
  );
});

void test("rejects sonar-zero-open-issues skipped, cancelled, or missing on pull_request", () => {
  const skipped = { "sonar-zero-open-issues": { result: "skipped" } };
  const cancelled = { "sonar-zero-open-issues": { result: "cancelled" } };
  const missing = { "sonar-zero-open-issues": { result: "" } };
  assert.deepEqual(findNeedsFailures(skipped, "pull_request"), ["sonar-zero-open-issues: skipped"]);
  assert.deepEqual(findNeedsFailures(cancelled, "pull_request"), [
    "sonar-zero-open-issues: cancelled",
  ]);
  assert.deepEqual(findNeedsFailures(missing, "pull_request"), [
    "sonar-zero-open-issues: missing result",
  ]);
  assert.deepEqual(
    findNeedsFailures({ "sonar-zero-open-issues": { result: "success" } }, "pull_request"),
    [],
  );
});

void test("rejects sonar-zero-open-issues failure on any event", () => {
  const needs = { "sonar-zero-open-issues": { result: "failure" } };
  assert.deepEqual(findNeedsFailures(needs, "push"), ["sonar-zero-open-issues: failure"]);
  assert.deepEqual(findNeedsFailures(needs, "pull_request"), ["sonar-zero-open-issues: failure"]);
});

void test("does not allow arbitrary jobs skipped on push", () => {
  assert.deepEqual(findNeedsFailures({ quality: { result: "skipped" } }, "push"), [
    "quality: skipped",
  ]);
  assert.deepEqual(findNeedsFailures({ "harness-approval": { result: "skipped" } }, "push"), [
    "harness-approval: skipped",
  ]);
});

void test("parseSonarZeroIssuesJobId rejects multiple job ids", () => {
  assert.throws(
    () => parseSonarZeroIssuesJobId("sonar-zero-open-issues,harness-approval"),
    /comma/i,
  );
  assert.throws(() => parseSonarZeroIssuesJobId("a,b"), /single job id/);
  assert.equal(parseSonarZeroIssuesJobId("custom-sonar-gate"), "custom-sonar-gate");
  assert.equal(parseSonarZeroIssuesJobId(undefined), "sonar-zero-open-issues");
});

void test("renamed sonar job id may skip on push only for that id", () => {
  const needs = { "custom-sonar-gate": { result: "skipped" }, quality: { result: "success" } };
  assert.deepEqual(findNeedsFailures(needs, "push", "custom-sonar-gate"), []);
  assert.deepEqual(findNeedsFailures(needs, "push", "sonar-zero-open-issues"), [
    "custom-sonar-gate: skipped",
  ]);
});

void test("runCiPassedGate rejects comma-separated SONAR_ZERO_ISSUES_JOB", () => {
  assert.equal(
    runCiPassedGate(
      JSON.stringify({ a: { result: "success" } }),
      "push",
      "sonar-zero-open-issues,other",
    ),
    1,
  );
});

void test("requires GITHUB_EVENT_NAME to allow Sonar skip off pull_request", () => {
  assert.deepEqual(findNeedsFailures({ "sonar-zero-open-issues": { result: "skipped" } }), [
    "sonar-zero-open-issues: skipped",
  ]);
});

void test("parseNeedsJson fails closed on invalid input", () => {
  assert.throws(() => parseNeedsJson(""), /empty/);
  assert.throws(() => parseNeedsJson("[]"), /object/);
  assert.throws(() => parseNeedsJson(JSON.stringify({ job: { result: 1 } })), /invalid/);
});

void test("runCiPassedGate exit codes", () => {
  assert.equal(
    runCiPassedGate(
      JSON.stringify({ a: { result: "success" }, b: { result: "success" } }),
      "push",
    ),
    0,
  );
  assert.equal(runCiPassedGate(JSON.stringify({ a: { result: "failure" } }), "pull_request"), 1);
  assert.equal(runCiPassedGate(""), 1);
  assert.equal(
    runCiPassedGate(
      JSON.stringify({
        "sonar-zero-open-issues": { result: "skipped" },
        quality: { result: "success" },
      }),
      "push",
    ),
    0,
  );
});