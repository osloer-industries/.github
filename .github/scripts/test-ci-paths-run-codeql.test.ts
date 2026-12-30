import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveRunCodeql } from "./ci-paths-run-codeql.ts";

void test("resolveRunCodeql on push and schedule when full CI runs", () => {
  assert.equal(resolveRunCodeql("push", true), true);
  assert.equal(resolveRunCodeql("schedule", true), true);
  assert.equal(resolveRunCodeql("merge_group", true), true);
  assert.equal(resolveRunCodeql("push", false), false);
});

void test("resolveRunCodeql is false on pull_request", () => {
  assert.equal(resolveRunCodeql("pull_request", true), false);
  assert.equal(resolveRunCodeql("pull_request", false), false);
});