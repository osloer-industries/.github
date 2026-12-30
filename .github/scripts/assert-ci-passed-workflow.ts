/**
 * Contract checks for ci-passed reusable workflow and repository CI wiring.
 */
import { readRequiredFile } from "./read-required-file.ts";

const REUSABLE = ".github/workflows/ci-passed.yml";
const CI_WORKFLOW = ".github/workflows/ci.yml";
const GATE_SCRIPT = ".github/scripts/ci-passed-gate.ts";

let failed = false;

function fail(path: string, message: string): void {
  console.error(`::error::${path}: ${message}`);
  failed = true;
}

function requireSubstring(path: string, content: string, needle: string, message: string): void {
  if (!content.includes(needle)) {
    fail(path, message);
  }
}

const reusable = readRequiredFile(REUSABLE);
const ci = readRequiredFile(CI_WORKFLOW);
const script = readRequiredFile(GATE_SCRIPT);

const reusableNeedles: [string, string][] = [
  [
    "uses: $/.github/actions/ci-passed-gate",
    "must run the ci-passed-gate composite with self-repo $/ syntax (no sparse script checkout)",
  ],
  ["needs-json", "must accept needs-json input"],
  ["github-event-name", "must pass github.event_name into the composite"],
  ["sonar-zero-issues-job", "must accept sonar-zero-issues-job input for Sonar zero-issues caller job id"],
  ["ci-paths-scope-job", "must accept ci-paths-scope-job input for docs-only CI scope"],
  ["codeql-job", "must accept codeql-job input for off-PR CodeQL skip tolerance"],
  ["workflow-security-job", "must accept workflow-security-job input for conditional skip tolerance"],
];

for (const [needle, message] of reusableNeedles) {
  requireSubstring(REUSABLE, reusable, needle, message);
}

const gateScriptNeedles: [string, string][] = [
  ["ALLOWED_NEEDS_RESULTS", "must fail closed with an explicit success-only allowlist"],
  ['eventName === "merge_group"', "must allow sonar-analyze skipped only on merge_group"],
  ["parseSonarZeroIssuesJobId", "must parse a single Sonar zero-issues job id for push skip tolerance"],
];

for (const [needle, message] of gateScriptNeedles) {
  requireSubstring(GATE_SCRIPT, script, needle, message);
}

const ciWorkflowNeedles: [string, string][] = [
  ["merge_group:", "must list merge_group in on: for merge queue support"],
  ["checks_requested", "merge_group must use types: [checks_requested]"],
];

for (const [needle, message] of ciWorkflowNeedles) {
  requireSubstring(CI_WORKFLOW, ci, needle, message);
}

if (reusable.includes("continue-on-error: true")) {
  fail(REUSABLE, "must not use continue-on-error");
}

function ciPassedJobUsesAlways(ciYaml: string): boolean {
  const marker = "\n  ci-passed:";
  const start = ciYaml.indexOf(marker);
  if (start < 0) {
    return false;
  }
  const block = ciYaml.slice(start, start + 800);
  return block.includes("if: always()");
}

if (!ciPassedJobUsesAlways(ci)) {
  fail(CI_WORKFLOW, "ci-passed job must use if: always()");
}

const hasReusableCiPassed =
  ci.includes("uses: osloer-industries/.github/.github/workflows/ci-passed.yml@") ||
  ci.includes("uses: ./.github/workflows/ci-passed.yml");
const hasCompositeCiPassed =
  ci.includes("uses: osloer-industries/.github/.github/actions/ci-passed-gate@") ||
  ci.includes("uses: $/.github/actions/ci-passed-gate");
const hasInlineCiPassed = ci.includes("node .github/scripts/ci-passed-gate.ts");
if (!hasReusableCiPassed && !hasInlineCiPassed && !hasCompositeCiPassed) {
  fail(
    CI_WORKFLOW,
    "ci-passed must call the reusable workflow, the ci-passed-gate composite action, or run .github/scripts/ci-passed-gate.ts",
  );
}

const passesNeedsJson =
  ci.includes("NEEDS_JSON: ${{ toJSON(needs) }}") ||
  ci.includes("needs-json: ${{ toJSON(needs) }}");
if (!passesNeedsJson) {
  fail(CI_WORKFLOW, "ci-passed must pass toJSON(needs) into needs-json or NEEDS_JSON");
}

if (hasInlineCiPassed && !ci.includes("GITHUB_EVENT_NAME: ${{ github.event_name }}")) {
  fail(CI_WORKFLOW, "inlined ci-passed must pass GITHUB_EVENT_NAME into the gate step");
}

if (
  hasCompositeCiPassed &&
  !ci.includes("github-event-name: ${{ github.event_name }}") &&
  !ci.includes('github-event-name: "${{ github.event_name }}"')
) {
  fail(CI_WORKFLOW, "ci-passed composite must pass github-event-name from github.event_name");
}

function listCiJobIds(ciYaml: string): string[] {
  const lines = ciYaml.split("\n");
  let inJobs = false;
  const jobIds: string[] = [];
  const jobIdLine = /^ {2}(\w[\w-]*):\s*$/;
  for (const line of lines) {
    if (line === "jobs:") {
      inJobs = true;
      continue;
    }
    if (!inJobs) {
      continue;
    }
    if (line.length > 0 && !line.startsWith(" ")) {
      break;
    }
    const match = jobIdLine.exec(line);
    if (match !== null) {
      jobIds.push(match[1] ?? "");
    }
  }
  return jobIds;
}

function isSiblingJobHeader(line: string): boolean {
  return line.startsWith("  ") && !line.startsWith("    ") && line !== "  ci-passed:";
}

function parseNeedsListItem(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("- ")) {
    return null;
  }
  return trimmed.slice(2).trim();
}

function shouldEndNeedsList(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.length > 0 && !trimmed.startsWith("- ") && !line.startsWith("      ");
}

type CiPassedNeedsScan = {
  inCiPassed: boolean;
  inNeeds: boolean;
  needed: string[];
  finished: boolean;
};

function createCiPassedNeedsScan(): CiPassedNeedsScan {
  return { inCiPassed: false, inNeeds: false, needed: [], finished: false };
}

function scanCiPassedNeedsLine(line: string, scan: CiPassedNeedsScan): void {
  if (scan.finished) {
    return;
  }
  if (line === "  ci-passed:") {
    scan.inCiPassed = true;
    return;
  }
  if (!scan.inCiPassed) {
    return;
  }
  if (isSiblingJobHeader(line)) {
    scan.finished = true;
    return;
  }
  if (line.trim() === "needs:") {
    scan.inNeeds = true;
    return;
  }
  if (!scan.inNeeds) {
    return;
  }
  const need = parseNeedsListItem(line);
  if (need !== null) {
    scan.needed.push(need);
    return;
  }
  if (shouldEndNeedsList(line)) {
    scan.finished = true;
  }
}

function listCiPassedNeeds(ciYaml: string): string[] | null {
  const scan = createCiPassedNeedsScan();
  for (const line of ciYaml.split("\n")) {
    scanCiPassedNeedsLine(line, scan);
  }
  return scan.inCiPassed && scan.inNeeds ? scan.needed : null;
}

const jobIds = listCiJobIds(ci);
const needed = listCiPassedNeeds(ci);

if (needed === null) {
  fail(CI_WORKFLOW, "missing ci-passed job or needs list");
} else {
  const required = jobIds.filter((id) => id !== "ci-passed");
  for (const jobId of required) {
    if (!needed.includes(jobId)) {
      fail(CI_WORKFLOW, `ci-passed needs must include every other job (missing ${jobId})`);
    }
  }
  for (const jobId of needed) {
    if (!required.includes(jobId)) {
      fail(CI_WORKFLOW, `ci-passed needs lists unknown or duplicate job ${jobId}`);
    }
  }
}

if (failed) {
  process.exit(1);
}

console.log("ci-passed workflow contracts OK.");