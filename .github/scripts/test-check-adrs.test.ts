/** Unit tests for check-adrs.ts */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  checkAdrs,
  compareIsoDates,
  extractAdrH1,
  isValidCalendarDate,
  parseAdrFrontmatter,
  runCheckAdrsCli,
  statusBodyMatchesFrontmatter,
  validateAdrFileContent,
} from "./check-adrs.ts";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const checkAdrsScript = join(scriptDir, "check-adrs.ts");

const VALID_ADR = `---
adr: "0042"
title: Example decision
status: accepted
created: 2026-01-15
updated: 2026-01-20
changelog:
  - date: 2026-01-15
    summary: Accepted initial ADR.
  - date: 2026-01-20
    summary: Clarified consequences.
---

# ADR 0042: Example decision

## Status

Accepted

## Context

Context text.

## Decision

We decided.

## Consequences

Trade-offs.

## Alternatives considered

Other options.
`;

function tempRepo(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function writeAdr(repo: string, name: string, body: string): void {
  const dir = join(repo, "docs", "adr");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), body, "utf8");
}

void test("isValidCalendarDate rejects impossible dates", () => {
  assert.equal(isValidCalendarDate("2026-02-30"), false);
  assert.equal(isValidCalendarDate("2026-13-01"), false);
  assert.equal(isValidCalendarDate("not-a-date"), false);
  assert.equal(isValidCalendarDate("2026-02-28"), true);
});

void test("compareIsoDates orders chronologically", () => {
  assert.equal(compareIsoDates("2026-01-01", "2026-01-02") < 0, true);
  assert.equal(compareIsoDates("2026-01-02", "2026-01-01") > 0, true);
});

void test("extractAdrH1 parses title line", () => {
  const h1 = extractAdrH1("# ADR 0001: Title here\n");
  assert.deepEqual(h1, { number: "0001", title: "Title here" });
});

void test("parseAdrFrontmatter reads changelog list", () => {
  const block = readFrontmatterFrom(VALID_ADR);
  const fm = parseAdrFrontmatter(block);
  assert.equal(fm.adr, "0042");
  assert.equal(fm.changelog?.length, 2);
  assert.equal(fm.changelog?.[0]?.summary, "Accepted initial ADR.");
});

function readFrontmatterFrom(content: string): string {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(content);
  assert.ok(match?.[1]);
  return match[1];
}

void test("statusBodyMatchesFrontmatter allows superseded notes", () => {
  assert.equal(statusBodyMatchesFrontmatter("Superseded by ADR 0008.", "superseded"), true);
  assert.equal(statusBodyMatchesFrontmatter("Accepted", "accepted"), true);
  assert.equal(statusBodyMatchesFrontmatter("Proposed", "deprecated"), false);
});

void test("validateAdrFileContent accepts a complete ADR", () => {
  const findings = validateAdrFileContent("0042-example.md", VALID_ADR, "0042");
  assert.deepEqual(findings, []);
});

void test("validateAdrFileContent flags missing frontmatter", () => {
  const findings = validateAdrFileContent("0042-example.md", "# ADR 0042: X\n", "0042");
  assert.ok(findings.some((f) => f.message.includes("frontmatter")));
});

void test("validateAdrFileContent flags empty changelog", () => {
  const body = VALID_ADR.replace(
    /changelog:[\s\S]*?---/u,
    "changelog: []\n---",
  );
  const findings = validateAdrFileContent("0042-example.md", body, "0042");
  assert.ok(findings.some((f) => f.message.includes("changelog")));
});

void test("validateAdrFileContent flags H1 and adr mismatch", () => {
  const body = VALID_ADR.replace("# ADR 0042:", "# ADR 0099:");
  const findings = validateAdrFileContent("0042-example.md", body, "0042");
  assert.ok(findings.some((f) => f.message.includes("H1 ADR number")));
});

void test("validateAdrFileContent flags invalid calendar created date", () => {
  const body = VALID_ADR.replace("created: 2026-01-15", "created: 2026-02-30");
  const findings = validateAdrFileContent("0042-example.md", body, "0042");
  assert.ok(findings.some((f) => f.message.includes("created")));
});

void test("validateAdrFileContent flags status mismatch", () => {
  const body = VALID_ADR.replace("## Status\n\nAccepted", "## Status\n\nProposed");
  const findings = validateAdrFileContent("0042-example.md", body, "0042");
  assert.ok(findings.some((f) => f.message.includes("Status body")));
});

void test("checkAdrs skips when docs/adr is absent", () => {
  const repo = tempRepo("adr-missing-");
  try {
    const result = checkAdrs(repo);
    assert.equal(result.skipped, true);
    assert.equal(result.fileCount, 0);
    assert.equal(runCheckAdrsCli(repo), 0);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

void test("checkAdrs validates numbered files in docs/adr", () => {
  const repo = tempRepo("adr-valid-");
  try {
    writeAdr(repo, "0042-example.md", VALID_ADR);
    const result = checkAdrs(repo);
    assert.equal(result.skipped, false);
    assert.equal(result.fileCount, 1);
    assert.deepEqual(result.findings, []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

void test("check-adrs CLI exits 1 on invalid ADR", () => {
  const repo = tempRepo("adr-cli-fail-");
  try {
    writeAdr(repo, "0042-example.md", "# ADR 0042: broken\n");
    let exitCode = 0;
    try {
      execFileSync(process.execPath, ["--experimental-strip-types", checkAdrsScript, repo], {
        stdio: "pipe",
      });
    } catch (error) {
      if (error && typeof error === "object" && "status" in error && typeof error.status === "number") {
        exitCode = error.status;
      } else {
        throw error;
      }
    }
    assert.equal(exitCode, 1);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

void test("check-adrs CLI prints notice when docs/adr has no numbered ADRs", () => {
  const repo = tempRepo("adr-cli-notice-");
  try {
    mkdirSync(join(repo, "docs", "adr"), { recursive: true });
    const output = execFileSync(
      process.execPath,
      ["--experimental-strip-types", checkAdrsScript, repo],
      { encoding: "utf8" },
    );
    assert.match(output, /::notice::/);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});