import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const yaml = readFileSync(
  new URL("../workflows/auto-merge.yml", import.meta.url),
  "utf8",
);

void test("auto-merge sync runs via schedule runner without per-PR eligibility output gate", () => {
  const syncMatch =
    /- name: Sync auto-merge for open pull requests[\s\S]*?run: node/m.exec(yaml);
  assert.ok(syncMatch, "expected Sync auto-merge for open pull requests step");
  assert.doesNotMatch(
    syncMatch?.[0] ?? "",
    /auto-merge-eligibility\.outputs\.eligible/,
  );
});

void test("auto-merge job uses osloer-reviewer environment", () => {
  assert.match(yaml, /environment: \$\{\{ inputs\.reviewer-environment \|\| 'osloer-reviewer' \}\}/);
});