/** Unit tests for check-adrs.ts */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  checkAdrs,
  checkChangelogsAgainstBase,
  compareIsoDates,
  extractAdrH1,
  isValidCalendarDate,
  parseAdrFrontmatter,
  runCheckAdrsCli,
  statusBodyMatchesFrontmatter,
  validateAdrFileContent,
  validateChangelogGrew,
} from "./check-adrs.ts";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const checkAdrsScript = join(scriptDir, "check-adrs.ts");
const validAdrFixturePath = join(scriptDir, "../test-fixtures/adr/valid-0042.md");

function loadValidAdrFixture(): string {
  return readFileSync(validAdrFixturePath, "utf8");
}

function assertValidateFinding(body: string, messagePart: string): void {
  const findings = validateAdrFileContent("0042-example.md", body, "0042");
  assert.ok(findings.some((finding) => finding.message.includes(messagePart)));
}

function assertValidateFixture(mutator: (content: string) => string, messagePart: string): void {
  assertValidateFinding(mutator(loadValidAdrFixture()), messagePart);
}

function tempRepo(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** Writes the support files the standard requires, with an index linking the given ADR files. */
function writeAdrFolder(repo: string, indexed: readonly string[]): void {
  writeAdr(repo, "README.md", indexed.map((name) => `- [${name.slice(0, 4)}](${name})\n`).join(""));
  writeAdr(repo, "TEMPLATE.md", "# ADR 0000: Title\n");
  writeAdr(repo, ".markdownlint.json", "{}\n");
}

function assertFolderFinding(setup: (repo: string) => void, messagePart: string): void {
  const repo = tempRepo("adr-folder-");
  try {
    writeAdrFolder(repo, ["0042-example.md"]);
    writeAdr(repo, "0042-example.md", loadValidAdrFixture());
    setup(repo);
    const messages = checkAdrs(repo).findings.map((finding) => `${finding.file}: ${finding.message}`);
    assert.ok(
      messages.some((message) => message.includes(messagePart)),
      `expected ${JSON.stringify(messagePart)} in ${JSON.stringify(messages)}`,
    );
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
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
  const block = readFrontmatterFrom(loadValidAdrFixture());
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
  const findings = validateAdrFileContent("0042-example.md", loadValidAdrFixture(), "0042");
  assert.deepEqual(findings, []);
});

void test("validateAdrFileContent flags missing frontmatter", () => {
  const findings = validateAdrFileContent("0042-example.md", "# ADR 0042: X\n", "0042");
  assert.ok(findings.some((f) => f.message.includes("frontmatter")));
});

void test("validateAdrFileContent flags empty changelog", () => {
  assertValidateFixture(
    (content) => content.replace(/changelog:[\s\S]*?---/u, "changelog: []\n---"),
    "changelog",
  );
});

void test("validateAdrFileContent flags H1 and adr mismatch", () => {
  assertValidateFixture((content) => content.replace("# ADR 0042:", "# ADR 0099:"), "H1 ADR number");
});

void test("validateAdrFileContent flags invalid calendar created date", () => {
  assertValidateFixture(
    (content) => content.replace("created: 2026-01-15", "created: 2026-02-30"),
    "created",
  );
});

void test("validateAdrFileContent flags status mismatch", () => {
  assertValidateFixture(
    (content) => content.replace("## Status\n\nAccepted", "## Status\n\nProposed"),
    "Status body",
  );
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
    writeAdrFolder(repo, ["0042-example.md"]);
    writeAdr(repo, "0042-example.md", loadValidAdrFixture());
    const result = checkAdrs(repo);
    assert.equal(result.skipped, false);
    assert.equal(result.fileCount, 1);
    assert.deepEqual(result.findings, []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

void test("checkAdrs requires the support files", () => {
  assertFolderFinding((repo) => {
    rmSync(join(repo, "docs", "adr", "TEMPLATE.md"));
  }, "TEMPLATE.md: required file is missing");
});

void test("checkAdrs rejects filenames outside the standard", () => {
  assertFolderFinding((repo) => {
    writeAdr(repo, "notes.md", "# Notes\n");
  }, "notes.md: filename must be");
  assertFolderFinding((repo) => {
    writeAdr(repo, "0043-Mixed_Case.md", loadValidAdrFixture());
  }, "0043-Mixed_Case.md: filename must be");
});

void test("checkAdrs rejects duplicate ADR numbers", () => {
  assertFolderFinding((repo) => {
    writeAdr(repo, "0042-second.md", loadValidAdrFixture());
  }, "ADR number 0042 is already used by 0042-example.md");
});

void test("checkAdrs keeps the index and the folder in step", () => {
  assertFolderFinding((repo) => {
    writeAdr(repo, "README.md", "# ADRs\n");
  }, "index does not link 0042-example.md");
  assertFolderFinding((repo) => {
    writeAdrFolder(repo, ["0042-example.md", "0099-gone.md"]);
  }, "index links 0099-gone.md, which does not exist");
});

function superseded(replacementLine: string): string {
  return loadValidAdrFixture()
    .replace("status: accepted\n", `status: superseded\n${replacementLine}`)
    .replace("## Status\n\nAccepted", "## Status\n\nSuperseded");
}

void test("checkAdrs requires a superseded ADR to name an existing replacement", () => {
  for (const line of ["", 'superseded-by: "0099"\n', 'superseded-by: "0042"\n']) {
    assertFolderFinding((repo) => {
      writeAdr(repo, "0042-example.md", superseded(line));
    }, "must name an existing replacement");
  }
  const repo = tempRepo("adr-superseded-");
  try {
    writeAdrFolder(repo, ["0042-example.md", "0043-next.md"]);
    writeAdr(repo, "0042-example.md", superseded('superseded-by: "0043"\n'));
    writeAdr(repo, "0043-next.md", loadValidAdrFixture().replaceAll("0042", "0043"));
    assert.deepEqual(checkAdrs(repo).findings, []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

void test("validateAdrFileContent requires updated to equal the newest changelog date", () => {
  assertValidateFixture(
    (content) => content.replace(/^updated: .*$/mu, "updated: 2026-12-31"),
    "updated must equal the newest changelog date",
  );
});

void test("validateAdrFileContent matches required sections as whole headings", () => {
  assertValidateFixture((content) => content.replace("## Decision\n", "## Decision drivers\n"), "missing required section");
});

const NEW_ENTRY = "    summary: Clarified consequences.\n  - date: 2026-01-20\n    summary: Second edit that day.\n";

function withNewEntry(content: string): string {
  return content.replace("    summary: Clarified consequences.\n", NEW_ENTRY);
}

void test("validateChangelogGrew requires a new entry only when the ADR changed", () => {
  const before = loadValidAdrFixture();
  const edited = before.replace("Ctx.", "Changed context.");
  assert.deepEqual(validateChangelogGrew("a.md", before, before), []);
  assert.equal(validateChangelogGrew("a.md", before, edited).length, 1);
  assert.deepEqual(validateChangelogGrew("a.md", before, withNewEntry(edited)), []);
});

void test("validateChangelogGrew does not count removing an entry as a new one", () => {
  const before = loadValidAdrFixture();
  const shorter = before.replace("  - date: 2026-01-20\n    summary: Clarified consequences.\n", "");
  assert.equal(validateChangelogGrew("a.md", before, shorter).length, 1);
});

void test("the base comparison covers edited ADRs, ignores new ones and fails on a missing ref", () => {
  const repo = tempRepo("adr-base-");
  const git = (...args: string[]): void => {
    execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { stdio: "pipe" });
  };
  try {
    git("init", "-q");
    writeAdrFolder(repo, ["0042-example.md"]);
    writeAdr(repo, "0042-example.md", loadValidAdrFixture());
    git("add", "-A");
    git("commit", "-q", "-m", "base");
    const edited = loadValidAdrFixture().replace("Ctx.", "Changed context.");
    writeAdr(repo, "0042-example.md", edited);
    writeAdr(repo, "0043-new.md", loadValidAdrFixture().replaceAll("0042", "0043"));
    writeAdrFolder(repo, ["0042-example.md", "0043-new.md"]);
    assert.deepEqual(
      checkChangelogsAgainstBase(repo, "HEAD").map((finding) => finding.file),
      ["0042-example.md"],
    );
    assert.equal(runCheckAdrsCli(repo, "HEAD"), 1);
    assert.equal(runCheckAdrsCli(repo), 0);
    writeAdr(repo, "0042-example.md", withNewEntry(edited));
    assert.equal(runCheckAdrsCli(repo, "HEAD"), 0);
    assert.throws(() => checkChangelogsAgainstBase(repo, "no-such-ref"));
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