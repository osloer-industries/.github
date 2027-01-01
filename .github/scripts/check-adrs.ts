/**
 * Validates numbered Architecture Decision Records under docs/adr/ and the folder around them.
 * The standard is described in docs/adr/README.md of osloer-industries/.github.
 * Zero external dependencies — intended for org reusable adr-lint.yml.
 */
import { execFileSync } from "node:child_process";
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
const GIT_EXECUTABLE = "/usr/bin/git";
const ADR_FILENAME_RE = /^\d{4}(?:-[a-z0-9]+)+\.md$/u;
const INDEX_LINK_RE = /\]\((?:\.\/)?(\d{4}-[^)#]+\.md)(?:#[^)]*)?\)/gu;
const ADR_INDEX_FILE = "README.md";
const REQUIRED_SUPPORT_FILES = [ADR_INDEX_FILE, "TEMPLATE.md", ".markdownlint.json"] as const;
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
  const headings = new Set(content.split("\n").map((line) => line.trim()));
  for (const section of REQUIRED_ADR_SECTIONS) {
    if (!headings.has(section)) {
      pushFinding(findings, file, `missing required section ${JSON.stringify(section)}`);
    }
  }
}

function validateUpdatedMatchesChangelog(file: string, fm: Partial<AdrFrontmatter>, findings: AdrFinding[]): void {
  const dates = (fm.changelog ?? []).map((entry) => entry.date).filter((date) => isValidCalendarDate(date));
  const newest = dates.toSorted(compareIsoDates).at(-1);
  if (newest !== undefined && fm.updated !== undefined && fm.updated !== newest) {
    pushFinding(findings, file, `frontmatter updated must equal the newest changelog date (${newest})`);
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
  validateUpdatedMatchesChangelog(file, fm, findings);
  validateAdrStatusSection(file, content, fm, findings);
  validateRequiredAdrSections(file, content, findings);

  return findings;
}

function validateSupportFiles(entries: readonly string[], findings: AdrFinding[]): void {
  for (const name of REQUIRED_SUPPORT_FILES) {
    if (!entries.includes(name)) {
      pushFinding(findings, name, "required file is missing from docs/adr/");
    }
  }
}

function validateAdrFilenames(entries: readonly string[], findings: AdrFinding[]): void {
  const markdown = entries.filter((name) => name.toLowerCase().endsWith(".md"));
  for (const name of markdown) {
    if (name !== ADR_INDEX_FILE && name !== "TEMPLATE.md" && !ADR_FILENAME_RE.test(name)) {
      pushFinding(findings, name, "filename must be README.md, TEMPLATE.md or NNNN-lower-kebab-case.md");
    }
  }
}

function validateUniqueNumbers(files: readonly string[], findings: AdrFinding[]): void {
  const firstByNumber = new Map<string, string>();
  for (const file of files) {
    const number = file.slice(0, 4);
    const first = firstByNumber.get(number);
    if (first === undefined) {
      firstByNumber.set(number, file);
    } else {
      pushFinding(findings, file, `ADR number ${number} is already used by ${first}`);
    }
  }
}

function validateAdrIndex(adrDir: string, files: readonly string[], findings: AdrFinding[]): void {
  const indexPath = join(adrDir, ADR_INDEX_FILE);
  if (!existsSync(indexPath)) {
    return;
  }
  const linked = new Set(
    Array.from(readFileSync(indexPath, "utf8").matchAll(INDEX_LINK_RE), (match) => match[1] ?? ""),
  );
  for (const file of files) {
    if (!linked.has(file)) {
      pushFinding(findings, ADR_INDEX_FILE, `index does not link ${file}`);
    }
  }
  for (const target of linked) {
    if (!files.includes(target)) {
      pushFinding(findings, ADR_INDEX_FILE, `index links ${target}, which does not exist`);
    }
  }
}

/** A superseded ADR names its replacement in frontmatter, for example superseded-by: "0012". */
function validateSupersededBy(
  file: string,
  content: string,
  numbers: ReadonlySet<string>,
  findings: AdrFinding[],
): void {
  const block = readFrontmatterBlock(content) ?? "";
  if (readScalarFromBlock(block, "status")?.toLowerCase() !== "superseded") {
    return;
  }
  const replacement = readScalarFromBlock(block, "superseded-by") ?? "";
  if (replacement === file.slice(0, 4) || !numbers.has(replacement)) {
    pushFinding(findings, file, 'superseded ADR must name an existing replacement, for example superseded-by: "0012"');
  }
}

function validateAdrFolder(adrDir: string, files: readonly string[]): AdrFinding[] {
  const findings: AdrFinding[] = [];
  const entries = readdirSync(adrDir);
  validateSupportFiles(entries, findings);
  validateAdrFilenames(entries, findings);
  validateUniqueNumbers(files, findings);
  validateAdrIndex(adrDir, files, findings);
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

  const findings = validateAdrFolder(adrDir, files);
  const numbers = new Set(files.map((file) => file.slice(0, 4)));
  for (const file of files) {
    const match = NUMBERED_ADR_RE.exec(file);
    const fileNumber = match?.[1] ?? "";
    const content = readFileSync(join(adrDir, file), "utf8");
    findings.push(...validateAdrFileContent(file, content, fileNumber));
    validateSupersededBy(file, content, numbers, findings);
  }
  return { skipped: false, findings, fileCount: files.length };
}

function changelogEntryKeys(content: string): string[] {
  const entries = parseChangelogFromBlock(readFrontmatterBlock(content) ?? "") ?? [];
  return entries.map((entry) => JSON.stringify(entry));
}

/** An ADR that differs from its base version needs a changelog entry the base version does not have. */
export function validateChangelogGrew(file: string, before: string, after: string): AdrFinding[] {
  if (before === after) {
    return [];
  }
  const known = new Set(changelogEntryKeys(before));
  return changelogEntryKeys(after).some((key) => !known.has(key))
    ? []
    : [{ file, message: "ADR changed without a new changelog entry" }];
}

function git(repoRoot: string, args: readonly string[]): string {
  return execFileSync(GIT_EXECUTABLE, ["-C", repoRoot, ...args], { encoding: "utf8" });
}

/** Compares numbered ADRs with `baseRef`. Throws when the ref is missing, so CI fails instead of skipping the check. */
export function checkChangelogsAgainstBase(repoRoot: string, baseRef: string): AdrFinding[] {
  const base = git(repoRoot, ["rev-parse", "--verify", "--end-of-options", `${baseRef}^{commit}`]).trim();
  const baseFiles = new Set(
    git(repoRoot, ["ls-tree", "--name-only", base, "docs/adr/"]).split("\n").filter((path) => path.length > 0),
  );
  return listNumberedAdrFilenames(join(repoRoot, "docs", "adr"))
    .filter((file) => baseFiles.has(`docs/adr/${file}`))
    .flatMap((file) =>
      validateChangelogGrew(
        file,
        git(repoRoot, ["show", `${base}:docs/adr/${file}`]),
        readFileSync(join(repoRoot, "docs", "adr", file), "utf8"),
      ),
    );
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
export function runCheckAdrsCli(repoRoot: string, baseRef = ""): number {
  const result = checkAdrs(repoRoot);
  if (result.skipped) {
    process.stdout.write(
      "::notice::check-adrs: no numbered ADRs under docs/adr/; skipping validation.\n",
    );
    return 0;
  }
  const findings =
    baseRef === "" ? result.findings : [...result.findings, ...checkChangelogsAgainstBase(repoRoot, baseRef)];
  if (findings.length === 0) {
    process.stdout.write(`  ✓  ${result.fileCount} ADR(s) valid\n`);
    return 0;
  }
  process.stderr.write(`${formatAdrFindings(findings)}\n`);
  process.stderr.write(`\n  ${findings.length} error(s) in ADR validation\n`);
  return 1;
}

export function isDirectExecution(moduleUrl: string, argvEntry: string | undefined): boolean {
  if (argvEntry === undefined) {
    return false;
  }
  return moduleUrl === pathToFileURL(resolve(argvEntry)).href;
}

if (isDirectExecution(import.meta.url, process.argv[1])) {
  const code = runCheckAdrsCli(resolveRepoRootFromArgv(process.argv.slice(2)), process.env["ADR_CHECK_BASE_REF"]);
  process.exit(code);
}