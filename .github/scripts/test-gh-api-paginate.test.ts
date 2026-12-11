import assert from "node:assert/strict";
import { test } from "node:test";
import {
  flattenCheckRunsFromSlurpPages,
  parseGhApiCheckRunSlurpPages,
  parseGhApiSlurpStdout,
} from "./gh-api-paginate.ts";

void test("parseGhApiSlurpStdout accepts slurp array of pages", () => {
  const stdout = JSON.stringify([
    { check_runs: [{ name: "ci-passed", status: "completed", conclusion: "success" }] },
    { check_runs: [{ name: "lint", status: "completed", conclusion: "success" }] },
  ]);
  const pages = parseGhApiCheckRunSlurpPages(stdout);
  assert.equal(pages.length, 2);
  const runs = flattenCheckRunsFromSlurpPages(pages);
  assert.equal(runs.length, 2);
  assert.equal(runs[0]?.name, "ci-passed");
});

void test("parseGhApiSlurpStdout accepts single-page object", () => {
  const stdout = JSON.stringify({
    check_runs: [{ name: "ci-passed", status: "completed", conclusion: "success" }],
  });
  const pages = parseGhApiSlurpStdout(stdout);
  assert.equal(pages.length, 1);
});

void test("flattenCheckRunsFromSlurpPages merges many pages", () => {
  const pages = Array.from({ length: 35 }, (_, index) => ({
    check_runs: [{ name: `job-${index}`, status: "completed", conclusion: "success" }],
  }));
  const runs = flattenCheckRunsFromSlurpPages(pages);
  assert.equal(runs.length, 35);
});