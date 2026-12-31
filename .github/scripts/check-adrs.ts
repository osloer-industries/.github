/**
 * Validates numbered Architecture Decision Records under docs/adr/.
 * Zero external dependencies — intended for org reusable adr-lint.yml.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const VALID_ADR_STATUSES = ["proposed", "accepted", "deprecated", "superseded"] as const;

export type AdrStatus = (typeof VALID_ADR_STATUSES)[number];

export const REQUIRED_ADR_SECTIONS = [
  "## Status",
  "## Context",
  "## Decision",
  "## Consequences",
  "## Alternatives considered",
] as const;

export interface ChangelogEntry {
  date: string;
  summary: string;
}

export interface AdrFrontmatter {
  adr: string;
  title: string;
  status: string;
  created: string;
  updated: string;
  changelog: ChangelogEntry[];
}

export interface AdrFinding {
  file: string;
  message: string;
}

const NUMBERED_ADR_RE = /^(\d{4})-.+\.md$/u;
const H1_RE = /^# ADR (\d{4}): (.+)$/u;

export function isValidCalendarDate(iso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(iso);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function compareIsoDates(left: string, right: string): number {
  return left.localeCompare(right);
}

export function parseScalarYaml(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function readFrontmatterBlock(content: string): string | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/u.exec(content);
  return match?.[1] ?? null;
}

function readScalarFromBlock(block: string, key: string): string | undefined {
  for (const line of block.split("\n")) {
    if (line.startsWith(`${key}:`)) {
      return parseScalarYaml(line.slice(key.length + 1));
    }
  }
  return undefined;
}

function changelogSectionStart(lines: readonly string[]): number {
  for (let index = 0; index < lines.length; index++) {
    if (lines[index]?.trim() === "changelog:") {
      return index + 1;
    }
  }
  return -1;
}

function flushOpenChangelogDate(entries: ChangelogEntry[], currentDate: string | undefined): string | undefined {
  if (currentDate !== undefined) {
    entries.push({ date: currentDate, summary: "" });
    return undefined;
  }
  return currentDate;
}

function leadingWhitespaceLength(line: string): number {
  let index = 0;
  while (index < line.length && (line[index] === " " || line[index] === "\t")) {
    index++;
  }
  return index;
}

function parseChangelogDateLine(line: string): string | null {
  const start = leadingWhitespaceLength(line);
  const rest = line.slice(start);
  if (!rest.startsWith("- date:")) {
    return null;
  }
  return parseScalarYaml(rest.slice("- date:".length));
}

function parseChangelogSummaryLine(line: string): string | null {
  const start = leadingWhitespaceLength(line);
  if (!line.startsWith("summary:", start)) {
    return null;
  }
  return parseScalarYaml(line.slice(start + "summary:".length));
}

function parseChangelogLine(
  line: string,
  entries: ChangelogEntry[],
  currentDate: string | undefined,
): string | undefined {
  const dateValue = parseChangelogDateLine(line);
  if (dateValue !== null) {
    flushOpenChangelogDate(entries, currentDate);
    return dateValue;
  }
  const summaryValue = parseChangelogSummaryLine(line);
  if (summaryValue !== null && currentDate !== undefined) {
    entries.push({ date: currentDate, summary: summaryValue });
    return undefined;
  }
  return currentDate;
}

export function parseChangelogFromBlock(block: string): ChangelogEntry[] | null {
  const lines = block.split("\n");
  const changelogStart = changelogSectionStart(lines);
  if (changelogStart < 0) {
    return null;
  }

  const entries: ChangelogEntry[] = [];
  let currentDate: string | undefined;
  for (let index = changelogStart; index < lines.length; index++) {
    const line = lines[index] ?? "";
    if (/^\S/u.test(line) && !line.startsWith("-")) {
      break;
    }
    currentDate = parseChangelogLine(line, entries, currentDate);
  }
  flushOpenChangelogDate(entries, currentDate);
  return entries;
}

export function parseAdrFrontmatter(block: string): Partial<AdrFrontmatter> {
  const changelog = parseChangelogFromBlock(block);
  const parsed: Partial<AdrFrontmatter> = {};
  const adr = readScalarFromBlock(block, "adr");
  const title = readScalarFromBlock(block, "title");
  const status = readScalarFromBlock(block, "status");
  const created = readScalarFromBlock(block, "created");
  const updated = readScalarFromBlock(block, "updated");
  if (adr !== undefined) {
    parsed.adr = adr;
  }
  if (title !== undefined) {
    parsed.title = title;
  }
  if (status !== undefined) {
    parsed.status = status;
  }
  if (created !== undefined) {
    parsed.created = created;
  }
  if (updated !== undefined) {
    parsed.updated = updated;
  }
  if (changelog !== null) {
    parsed.changelog = changelog;
  }
  return parsed;
}

export function extractAdrH1(content: string): { number: string; title: string } | null {
  for (const line of content.split("\n")) {
    if (line.startsWith("# ADR ")) {
      const match = H1_RE.exec(line);
      if (!match) {
        return null;
      }
      return { number: match[1] ?? "", title: match[2] ?? "" };
    }
  }
  return null;
}

export function firstNonEmptyLineAfterSection(content: string, heading: string): string | null {
  const lines = content.split("\n");
  let inSection = false;
  for (const line of lines) {
    if (line.startsWith("## ") && line.trim() !== heading) {
      inSection = false;
    }
    if (line.trim() === heading) {
      inSection = true;
      continue;
    }
    if (!inSection) {
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return null;
}

export function statusBodyMatchesFrontmatter(bodyLine: string, fmStatus: string): boolean {
  const body = bodyLine.trim().toLowerCase();
  const status = fmStatus.trim().toLowerCase();
  if (body === status) {
    return true;
  }
  if (body.startsWith(status)) {
    return true;
  }
  const firstWord = body.split(/\s+/u)[0] ?? "";
  return firstWord === status;
}

const ADR_STATUS_SET: ReadonlySet<string> = new Set(VALID_ADR_STATUSES);

export function isAdrStatus(value: string): value is AdrStatus {
  return ADR_STATUS_SET.has(value.trim().toLowerCase());
}

export function listNumberedAdrFilenames(adrDir: string): string[] {
  if (!existsSync(adrDir)) {
    return [];
  }
  return readdirSync(adrDir)
    .filter((name) => NUMBERED_ADR_RE.test(name))
    .toSorted((left, right) => left.localeCompare(right));
}

function pushFinding(findings: AdrFinding[], file: string, message: string): void {
  findings.push({ file, message });
}

function validateChangelog(file: string, changelog: ChangelogEntry[] | undefined, findings: AdrFinding[]): void {
  if (changelog === undefined || changelog.length === 0) {
    pushFinding(findings, file, "frontmatter changelog must be a non-empty list of date/summary entries");
    return;
  }
  for (const [index, entry] of changelog.entries()) {
    if (!isValidCalendarDate(entry.date)) {
      pushFinding(findings, file, `changelog[${index}].date is not a valid calendar date (${JSON.stringify(entry.date)})`);
    }
    if (entry.summary.trim().length === 0) {
      pushFinding(findings, file, `changelog[${index}].summary must be non-empty`);
    }
  }
}

function validateAdrIdentityFields(
  file: string,
  fm: Partial<AdrFrontmatter>,
  fileNumber: string,
  findings: AdrFinding[],
): void {
  if (!fm.adr || !/^\d{4}$/u.test(fm.adr)) {
    pushFinding(findings, file, "frontmatter adr must be a 4-digit string matching the filename prefix");
    return;
  }
  if (fm.adr !== fileNumber) {
    pushFinding(
      findings,
      file,
      `frontmatter adr ${JSON.stringify(fm.adr)} does not match filename prefix ${JSON.stringify(fileNumber)}`,
    );
  }
  if (!fm.title || fm.title.trim().length === 0) {
    pushFinding(findings, file, "frontmatter title must be non-empty");
  }
}

function validateAdrHeading(
  file: string,
  content: string,
  fm: Partial<AdrFrontmatter>,
  fileNumber: string,
  findings: AdrFinding[],
): void {
  const h1 = extractAdrH1(content);
  if (!h1) {
    pushFinding(findings, file, "missing H1 heading # ADR NNNN: <title>");
    return;
  }
  if (h1.number !== fileNumber) {
    pushFinding(
      findings,
      file,
      `H1 ADR number ${JSON.stringify(h1.number)} does not match filename prefix ${JSON.stringify(fileNumber)}`,
    );
  }
  if (fm.title && h1.title !== fm.title) {
    pushFinding(
      findings,
      file,
      `H1 title ${JSON.stringify(h1.title)} does not match frontmatter title ${JSON.stringify(fm.title)}`,
    );
  }
}

function validateAdrDateFields(file: string, fm: Partial<AdrFrontmatter>, findings: AdrFinding[]): void {
  if (!fm.created || !isValidCalendarDate(fm.created)) {
    pushFinding(findings, file, "frontmatter created must be a valid YYYY-MM-DD calendar date");
  }
  if (!fm.updated || !isValidCalendarDate(fm.updated)) {
    pushFinding(findings, file, "frontmatter updated must be a valid YYYY-MM-DD calendar date");
  }
  if (
    fm.created &&
    fm.updated &&
    isValidCalendarDate(fm.created) &&
    isValidCalendarDate(fm.updated) &&
    compareIsoDates(fm.updated, fm.created) < 0
  ) {
    pushFinding(findings, file, "frontmatter updated must be on or after created");
  }
}

function validateAdrStatusField(file: string, fm: Partial<AdrFrontmatter>, findings: AdrFinding[]): void {
  if (!fm.status || !isAdrStatus(fm.status)) {
    pushFinding(
      findings,
      file,
      `frontmatter status must be one of: ${VALID_ADR_STATUSES.join(", ")}`,
    );
  }
}

function validateAdrStatusSection(
  file: string,
  content: string,
  fm: Partial<AdrFrontmatter>,
  findings: AdrFinding[],
): void {
  if (!fm.status || !isAdrStatus(fm.status)) {
    return;
  }
  const statusLine = firstNonEmptyLineAfterSection(content, "## Status");
  if (!statusLine) {
    pushFinding(findings, file, "## Status section must have a non-empty status line");
    return;
  }
  if (!statusBodyMatchesFrontmatter(statusLine, fm.status)) {
    pushFinding(
      findings,
      file,
      `## Status body ${JSON.stringify(statusLine)} does not match frontmatter status ${JSON.stringify(fm.status)}`,
    );
  }
}

function validateRequiredAdrSections(file: string, content: string, findings: AdrFinding[]): void {
  for (const section of REQUIRED_ADR_SECTIONS) {
    if (!content.includes(section)) {
      pushFinding(findings, file, `missing required section ${JSON.stringify(section)}`);
    }
  }
}

export function validateAdrFileContent(file: string, content: string, fileNumber: string): AdrFinding[] {
  const findings: AdrFinding[] = [];
  const block = readFrontmatterBlock(content);
  if (block === null) {
    pushFinding(findings, file, "missing YAML frontmatter (expected --- block at top)");
    return findings;
  }

  const fm = parseAdrFrontmatter(block);
  validateAdrIdentityFields(file, fm, fileNumber, findings);
  validateAdrHeading(file, content, fm, fileNumber, findings);
  validateAdrStatusField(file, fm, findings);
  validateAdrDateFields(file, fm, findings);
  validateChangelog(file, fm.changelog, findings);
  validateAdrStatusSection(file, content, fm, findings);
  validateRequiredAdrSections(file, content, findings);

  return findings;
}

export interface CheckAdrsResult {
  skipped: boolean;
  findings: AdrFinding[];
  fileCount: number;
}

export function checkAdrs(repoRoot: string): CheckAdrsResult {
  const adrDir = join(repoRoot, "docs", "adr");
  const files = listNumberedAdrFilenames(adrDir);
  if (files.length === 0) {
    return { skipped: true, findings: [], fileCount: 0 };
  }

  const findings: AdrFinding[] = [];
  for (const file of files) {
    const match = NUMBERED_ADR_RE.exec(file);
    const fileNumber = match?.[1] ?? "";
    const content = readFileSync(join(adrDir, file), "utf8");
    findings.push(...validateAdrFileContent(file, content, fileNumber));
  }
  return { skipped: false, findings, fileCount: files.length };
}

export function resolveRepoRootFromArgv(argv: readonly string[]): string {
  const positional = argv.filter((arg) => !arg.startsWith("-"));
  if (positional.length > 0) {
    return resolve(positional[0] ?? process.cwd());
  }
  return process.cwd();
}

export function formatAdrFindings(findings: readonly AdrFinding[]): string {
  return findings.map((finding) => `  ✗  ${finding.file}: ${finding.message}`).join("\n");
}

/** @returns process exit code (0 success, 1 failure). */
export function runCheckAdrsCli(repoRoot: string): number {
  const result = checkAdrs(repoRoot);
  if (result.skipped) {
    process.stdout.write(
      "::notice::check-adrs: no numbered ADRs under docs/adr/; skipping validation.\n",
    );
    return 0;
  }
  if (result.findings.length === 0) {
    process.stdout.write(`  ✓  ${result.fileCount} ADR(s) valid\n`);
    return 0;
  }
  process.stderr.write(`${formatAdrFindings(result.findings)}\n`);
  process.stderr.write(`\n  ${result.findings.length} error(s) in ADR validation\n`);
  return 1;
}

export function isDirectExecution(moduleUrl: string, argvEntry: string | undefined): boolean {
  if (argvEntry === undefined) {
    return false;
  }
  return moduleUrl === pathToFileURL(resolve(argvEntry)).href;
}

if (isDirectExecution(import.meta.url, process.argv[1])) {
  const code = runCheckAdrsCli(resolveRepoRootFromArgv(process.argv.slice(2)));
  process.exit(code);
}