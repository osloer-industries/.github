/**
 * Reusable workflows that also run on caller events (push, pull_request, …) must not
 * branch on github.event_name == 'workflow_call' (that is the caller's event).
 * Job-level expressions need fallbacks for empty inputs on direct triggers.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { readRequiredFile } from "./read-required-file.ts";

const WORKFLOWS_DIR = ".github/workflows";

const DIRECT_TRIGGERS = [
  "push:",
  "pull_request:",
  "pull_request_target:",
  "workflow_dispatch:",
  "schedule:",
  "merge_group:",
] as const;

const JOB_SCALAR_KEYS = new Set([
  "if",
  "timeout-minutes",
  "runs-on",
  "environment",
  "name",
  "container",
  "services",
  "outputs",
  "defaults",
  "strategy",
  "continue-on-error",
  "concurrency",
]);

const JOB_HEADER_LINE = /^ {2}(\w[\w-]*):\s*$/;
const SIBLING_JOB_LINE = /^ {2}\S/;

function parseJobScalarLine(line: string): { key: string; value: string } | null {
  if (!line.startsWith("    ")) {
    return null;
  }
  const colon = line.indexOf(":", 4);
  if (colon < 0) {
    return null;
  }
  const key = line.slice(4, colon).trim();
  if (!/^\w[\w-]*$/.test(key)) {
    return null;
  }
  return { key, value: line.slice(colon + 1).trimEnd() };
}

function hasWorkflowCallAndDirectTrigger(yaml: string): boolean {
  if (!/^on:\s*$/m.test(yaml) && !yaml.includes("\non:")) {
    return false;
  }
  if (!yaml.includes("workflow_call:")) {
    return false;
  }
  return DIRECT_TRIGGERS.some((trigger) => yaml.includes(`\n  ${trigger}`) || yaml.includes(`\n${trigger}`));
}

function inputsNeedFallback(key: string, value: string): boolean {
  return (
    JOB_SCALAR_KEYS.has(key) &&
    value.includes("${{") &&
    value.includes("inputs.") &&
    !value.includes("||")
  );
}

type JobScalarFinding = { jobId: string; line: string; text: string };

type JobScalarScan = {
  inJobs: boolean;
  currentJob: string;
  inSteps: boolean;
};

function createJobScalarScan(): JobScalarScan {
  return { inJobs: false, currentJob: "", inSteps: false };
}

function pushInputFallbackFinding(
  findings: JobScalarFinding[],
  jobId: string,
  lineNumber: number,
  line: string,
  scalar: { key: string; value: string },
): void {
  if (!inputsNeedFallback(scalar.key, scalar.value)) {
    return;
  }
  findings.push({
    jobId,
    line: String(lineNumber),
    text: line.trim(),
  });
}

function applyJobHeaderLine(line: string, scan: JobScalarScan): boolean {
  const jobMatch = JOB_HEADER_LINE.exec(line);
  if (!jobMatch) {
    return false;
  }
  scan.currentJob = jobMatch[1] ?? "";
  scan.inSteps = false;
  return true;
}

function scanActiveJobLine(
  line: string,
  lineNumber: number,
  scan: JobScalarScan,
  findings: JobScalarFinding[],
): void {
  if (scan.currentJob === "" || line.length === 0) {
    return;
  }
  if (line.startsWith("    steps:")) {
    scan.inSteps = true;
    return;
  }
  if (scan.inSteps) {
    return;
  }
  if (!line.startsWith("    ")) {
    if (SIBLING_JOB_LINE.exec(line)) {
      scan.currentJob = "";
      scan.inSteps = false;
    }
    return;
  }
  const scalar = parseJobScalarLine(line);
  if (scalar === null) {
    return;
  }
  pushInputFallbackFinding(findings, scan.currentJob, lineNumber, line, scalar);
}

function scanJobScalarLine(
  line: string,
  lineNumber: number,
  scan: JobScalarScan,
  findings: JobScalarFinding[],
): void {
  if (line.startsWith("jobs:")) {
    scan.inJobs = true;
    return;
  }
  if (!scan.inJobs) {
    return;
  }
  if (applyJobHeaderLine(line, scan)) {
    return;
  }
  scanActiveJobLine(line, lineNumber, scan, findings);
}

function jobLevelScalarsWithoutSteps(yaml: string): JobScalarFinding[] {
  const findings: JobScalarFinding[] = [];
  const scan = createJobScalarScan();
  const lines = yaml.split("\n");
  for (let i = 0; i < lines.length; i++) {
    scanJobScalarLine(lines[i] ?? "", i + 1, scan, findings);
  }
  return findings;
}

function listWorkflowFiles(): string[] {
  try {
    return readdirSync(WORKFLOWS_DIR)
      .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
      .map((name) => join(WORKFLOWS_DIR, name));
  } catch {
    console.error(`::error::Could not read ${WORKFLOWS_DIR}`);
    process.exit(1);
    throw new Error(`Could not read ${WORKFLOWS_DIR}`);
  }
}

let failed = false;

for (const workflowPath of listWorkflowFiles()) {
  const yaml = readRequiredFile(workflowPath);
  if (!hasWorkflowCallAndDirectTrigger(yaml)) {
    continue;
  }

  if (
    yaml.includes("github.event_name == 'workflow_call'") ||
    yaml.includes('github.event_name == "workflow_call"')
  ) {
    console.error(
      `::error::${workflowPath} must not compare github.event_name to workflow_call inside a reusable workflow (caller event is visible, not the call boundary)`,
    );
    failed = true;
  }

  for (const finding of jobLevelScalarsWithoutSteps(yaml)) {
    console.error(
      `::error::${workflowPath}:${finding.line} job ${finding.jobId} job-level inputs.* needs a fallback on direct triggers: ${finding.text}`,
    );
    failed = true;
  }
}

if (failed) {
  process.exit(1);
}

console.log("Reusable workflow direct-trigger contracts OK.");