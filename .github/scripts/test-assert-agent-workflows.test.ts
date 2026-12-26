import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkAgentWorkflowFile } from "./assert-agent-workflows.ts";

const SCRIPT = fileURLToPath(
  new URL("./assert-agent-workflows.ts", import.meta.url),
);
const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const FIXTURES = join(REPO_ROOT, "test-fixtures/agent-workflows");

function runChecker(workflowsDir: string): { status: number; stdout: string; stderr: string } {
  const result = spawnSync(
    process.execPath,
    ["--experimental-strip-types", SCRIPT, "--dir", workflowsDir],
    { cwd: REPO_ROOT, encoding: "utf8" },
  );
  return {
    status: result.status ?? 1,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function runIsolatedFixture(fixtureName: string): { status: number; stderr: string } {
  const root = mkdtempSync(join(tmpdir(), "agent-workflow-contract-"));
  const dir = join(root, "workflows");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, fixtureName), readFileSync(join(FIXTURES, fixtureName), "utf8"));
  const { status, stderr } = runChecker(dir);
  return { status, stderr };
}

void test("assert-agent-workflows passes on repository workflows with zero LLM jobs", () => {
  const { status, stdout } = runChecker(".github/workflows");
  assert.equal(status, 0);
  assert.match(stdout, /0 LLM jobs checked/);
});

void test("compliant Langfuse-style fixture passes", () => {
  const { status, stderr } = runIsolatedFixture("compliant.workflow.yml");
  assert.equal(status, 0, stderr);
});

const FAILING_FIXTURES: { file: string; needle: string }[] = [
  { file: "bad-dangerous-trigger.workflow.yml", needle: "dangerous" },
  { file: "bad-workflow-permissions.workflow.yml", needle: "workflow-level permissions" },
  { file: "bad-missing-concurrency.workflow.yml", needle: "concurrency" },
  { file: "bad-llm-job-write-perm.workflow.yml", needle: "read or none" },
  { file: "bad-llm-timeout.workflow.yml", needle: "timeout-minutes" },
  { file: "bad-checkout-persist.workflow.yml", needle: "persist-credentials" },
  { file: "bad-claude-flow-mapping.workflow.yml", needle: "show_full_output" },
  { file: "bad-claude-bash-block.workflow.yml", needle: "Bash(npm" },
  { file: "bad-claude-old-pin.workflow.yml", needle: "pin comment must be" },
  { file: "bad-unclassified-llm.workflow.yml", needle: "unclassified LLM" },
  { file: "bad-llm-npm.workflow.yml", needle: "repository-controlled" },
  { file: "bad-publisher-llm.workflow.yml", needle: "publisher" },
  { file: "bad-codex-unsafe.workflow.yml", needle: "safety-strategy" },
  { file: "bad-secret-job-env.workflow.yml", needle: "job-level env" },
];

for (const { file, needle } of FAILING_FIXTURES) {
  void test(`reject fixture ${file}`, () => {
    const { status, stderr } = runIsolatedFixture(file);
    assert.notEqual(status, 0);
    assert.ok(stderr.includes(needle), stderr);
  });
}

void test("checkAgentWorkflowFile reports block scalar claude_args for compliant file", () => {
  const yaml = readFileSync(join(FIXTURES, "compliant.workflow.yml"), "utf8");
  const { findings, llmJobs } = checkAgentWorkflowFile("compliant.workflow.yml", yaml);
  assert.equal(findings.length, 0);
  assert.equal(llmJobs, 1);
});

void test("fixture directory contains at least one failing workflow when scanned together", () => {
  const { status } = runChecker(FIXTURES);
  assert.notEqual(status, 0);
});