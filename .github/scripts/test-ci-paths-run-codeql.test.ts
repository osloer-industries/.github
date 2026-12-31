import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parsePullRequestDraft,
  resolveRunCodeql,
} from "./ci-paths-run-codeql.ts";

void test("resolveRunCodeql on push and schedule when full CI runs", () => {
  assert.equal(resolveRunCodeql("push", true, false), true);
  assert.equal(resolveRunCodeql("schedule", true, false), true);
  assert.equal(resolveRunCodeql("merge_group", true, false), true);
  assert.equal(resolveRunCodeql("push", false, false), false);
});

void test("draft pull_request skips CodeQL when full CI runs", () => {
  assert.equal(resolveRunCodeql("pull_request", true, true), false);
});

void test("ready (non-draft) pull_request runs CodeQL when full CI runs", () => {
  assert.equal(resolveRunCodeql("pull_request", true, false), true);
  assert.equal(resolveRunCodeql("pull_request", false, false), false);
});

void test("parsePullRequestDraft", () => {
  assert.equal(parsePullRequestDraft("true"), true);
  assert.equal(parsePullRequestDraft("false"), false);
  assert.equal(parsePullRequestDraft(""), false);
  assert.throws(() => parsePullRequestDraft("maybe"));
});