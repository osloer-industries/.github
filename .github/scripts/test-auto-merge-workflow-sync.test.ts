import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WORKFLOW = fileURLToPath(
  new URL("../workflows/auto-merge.yml", import.meta.url),
);

void test("Sync auto-merge runs without eligibility gate for cleanup", () => {
  const yaml = readFileSync(WORKFLOW, "utf8");
  const syncMatch =
    /- name: Sync auto-merge state[\s\S]*?if:[\s\S]*?env:/m.exec(yaml);
  assert.ok(syncMatch, "expected Sync auto-merge state step");
  assert.doesNotMatch(
    syncMatch[0],
    /auto-merge-eligibility\.outputs\.eligible/,
    "sync must run when ineligible to call --disable-auto",
  );
});