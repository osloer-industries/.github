import assert from "node:assert/strict";
import { test } from "node:test";
import { pathTriggersCodeql, resolveRunCodeql } from "./ci-paths-run-codeql.ts";

void test("pathTriggersCodeql matches analyzable code and workflow paths", () => {
  assert.equal(pathTriggersCodeql("src/index.ts"), true);
  assert.equal(pathTriggersCodeql("lib/foo.ts"), true);
  assert.equal(pathTriggersCodeql("app/page.tsx"), true);
  assert.equal(pathTriggersCodeql("api/route.ts"), true);
  assert.equal(pathTriggersCodeql("_api/handler.ts"), true);
  assert.equal(pathTriggersCodeql("scripts/ci/foo.ts"), true);
  assert.equal(pathTriggersCodeql(".github/workflows/ci.yml"), true);
  assert.equal(pathTriggersCodeql("package.json"), false);
  assert.equal(pathTriggersCodeql("docs/foo.md"), false);
  assert.equal(pathTriggersCodeql("README.md"), false);
});

void test("resolveRunCodeql on push and schedule when full CI runs", () => {
  assert.equal(resolveRunCodeql([], "push", true), true);
  assert.equal(resolveRunCodeql([], "schedule", true), true);
  assert.equal(resolveRunCodeql([], "merge_group", true), true);
  assert.equal(resolveRunCodeql([], "push", false), false);
});

void test("resolveRunCodeql is always false on pull_request (CodeQL runs on main push, schedule, merge_group)", () => {
  assert.equal(resolveRunCodeql(["docs/foo.md"], "pull_request", true), false);
  assert.equal(resolveRunCodeql([".github/workflows/ci.yml"], "pull_request", true), false);
  assert.equal(resolveRunCodeql(["src/a.ts"], "pull_request", true), false);
  assert.equal(resolveRunCodeql([], "pull_request", false), false);
});