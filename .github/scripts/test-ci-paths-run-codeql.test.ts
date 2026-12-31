import assert from "node:assert/strict";
import { test } from "node:test";
import {
  changedPathMatchesCodeqlPrPaths,
  pathMatchesCodeqlPrGlob,
  parseCodeqlPrPathLines,
  parseRepositoryPrivate,
  resolveRunCodeql,
} from "./ci-paths-run-codeql.ts";

void test("resolveRunCodeql on push and schedule when full CI runs", () => {
  const privateRepo = true;
  assert.equal(resolveRunCodeql("push", true, privateRepo, [], []), true);
  assert.equal(resolveRunCodeql("schedule", true, privateRepo, [], []), true);
  assert.equal(resolveRunCodeql("merge_group", true, privateRepo, [], []), true);
  assert.equal(resolveRunCodeql("push", false, privateRepo, [], []), false);
});

void test("resolveRunCodeql on public pull_request when full CI runs", () => {
  assert.equal(resolveRunCodeql("pull_request", true, false, [], []), true);
  assert.equal(resolveRunCodeql("pull_request", false, false, [], []), false);
});

void test("resolveRunCodeql on private pull_request without codeql-pr-paths", () => {
  assert.equal(resolveRunCodeql("pull_request", true, true, ["src/app.ts"], []), false);
});

void test("resolveRunCodeql on private pull_request when paths match", () => {
  const patterns = parseCodeqlPrPathLines("src/**\npolicy/**");
  assert.equal(
    resolveRunCodeql("pull_request", true, true, ["src/app.ts"], patterns),
    true,
  );
  assert.equal(
    resolveRunCodeql("pull_request", true, true, ["docs/readme.md"], patterns),
    false,
  );
});

void test("pathMatchesCodeqlPrGlob", () => {
  assert.equal(pathMatchesCodeqlPrGlob("src/foo.ts", "src/**"), true);
  assert.equal(pathMatchesCodeqlPrGlob("lib/foo.ts", "src/**"), false);
  assert.equal(pathMatchesCodeqlPrGlob("pkg/handler.go", "**/handler.go"), true);
});

void test("parseCodeqlPrPathLines skips blanks and comments", () => {
  assert.deepEqual(parseCodeqlPrPathLines("# comment\n\nsrc/**\n"), ["src/**"]);
});

void test("parseRepositoryPrivate", () => {
  assert.equal(parseRepositoryPrivate("true"), true);
  assert.equal(parseRepositoryPrivate("false"), false);
  assert.throws(() => parseRepositoryPrivate("maybe"));
});

void test("changedPathMatchesCodeqlPrPaths", () => {
  assert.equal(changedPathMatchesCodeqlPrPaths(["a.ts"], ["b/**"]), false);
  assert.equal(changedPathMatchesCodeqlPrPaths(["a.ts"], ["**/*.ts"]), true);
});