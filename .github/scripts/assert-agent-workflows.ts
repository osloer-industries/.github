/**
 * Fail-closed security contract for workflows that run LLM/agent steps
 * (anthropics/claude-code-action, openai/codex-action, and other unclassified LLM action name patterns).
 */
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkLlmJob, isLlmUses } from "./assert-agent-workflows-llm-job.ts";
import type { AgentWorkflowFinding } from "./assert-agent-workflows-types.ts";
import { readRequiredFile } from "./read-required-file.ts";
import {
  findPermissions,
  jobLines,
  listJobSpans,
  listStepSpans,
  parseStep,
  workflowPreamble,
  type JobSpan,
} from "./workflow-yaml-scan.ts";

export type { AgentWorkflowFinding } from "./assert-agent-workflows-types.ts";

const DEFAULT_WORKFLOWS_DIR = ".github/workflows";

const DANGEROUS_TRIGGERS = [
  "pull_request_target:",
  "workflow_run:",
  "issue_comment:",
] as const;

const WRITE_JOB_ALLOWED_USES = new Set<string>([
  "actions/checkout",
  "actions/setup-node",
  "actions/download-artifact",
  "actions/create-github-app-token",
]);

function usesActionName(uses: string): string {
  const at = uses.indexOf("@");
  if (at < 0) {
    return uses;
  }
  return uses.slice(0, at);
}

function jobHasWriteScope(perms: Map<string, string>): boolean {
  for (const [, value] of perms) {
    const normalized = value.replace(/['"]/g, "").toLowerCase();
    if (normalized !== "read" && normalized !== "none") {
      return true;
    }
  }
  return false;
}

function workflowPermissionsValid(preamble: readonly string[]): string | null {
  const perms = findPermissions(preamble, 0);
  if (perms === null) {
    return "workflow containing an LLM job must set top-level permissions ({} or contents: read only)";
  }
  const keys = [...perms.keys()];
  if (keys.length === 0) {
    return null;
  }
  if (keys.length === 1 && keys[0] === "contents" && perms.get("contents")?.replace(/['"]/g, "") === "read") {
    return null;
  }
  return "workflow-level permissions must be {} or only contents: read";
}

function hasConcurrency(preamble: readonly string[], jobSlice: readonly string[]): boolean {
  if (preamble.some((line) => line.trimStart().startsWith("concurrency:"))) {
    return true;
  }
  return jobSlice.some((line) => line.trim() === "concurrency:");
}

export function parseWorkflowDirFromArgv(argv: readonly string[]): string {
  const dirIndex = argv.indexOf("--dir");
  if (dirIndex < 0) {
    return DEFAULT_WORKFLOWS_DIR;
  }
  const value = argv[dirIndex + 1];
  if (value === undefined || value.startsWith("-")) {
    console.error("::error::--dir requires a path argument");
    process.exit(1);
    throw new Error("missing --dir value");
  }
  return value;
}

function listWorkflowFiles(workflowsDir: string): string[] {
  try {
    return readdirSync(workflowsDir)
      .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
      .map((name) => join(workflowsDir, name));
  } catch {
    console.error(`::error::Could not read ${workflowsDir}`);
    process.exit(1);
    throw new Error(`Could not read ${workflowsDir}`);
  }
}

function errorAnnotation(file: string, line: number | undefined, message: string): string {
  if (line === undefined) {
    return `::error file=${file}::${message}`;
  }
  return `::error file=${file},line=${line}::${message}`;
}

function checkPublisherJob(
  file: string,
  lines: readonly string[],
  span: JobSpan,
): AgentWorkflowFinding[] {
  const findings: AgentWorkflowFinding[] = [];
  const slice = jobLines(lines, span);
  const perms = findPermissions(slice, 4) ?? new Map<string, string>();
  if (!jobHasWriteScope(perms)) {
    return findings;
  }

  for (const stepSpan of listStepSpans(slice)) {
    const stepSlice = slice.slice(stepSpan.startLine, stepSpan.endLine);
    const step = parseStep(stepSlice);
    const lineNo = span.startLine + stepSpan.startLine;
    if (step.uses !== null && isLlmUses(step.uses)) {
      findings.push({
        file,
        line: lineNo,
        message: "publisher (write-scope) jobs must not contain LLM steps",
      });
    }
    if (step.uses !== null) {
      const name = usesActionName(step.uses);
      if (!WRITE_JOB_ALLOWED_USES.has(name)) {
        findings.push({
          file,
          line: lineNo,
          message: `write-scope job may only use ${[...WRITE_JOB_ALLOWED_USES].join(", ")} (found ${name})`,
        });
      }
    }
    if (step.run !== null) {
      findings.push({
        file,
        line: lineNo,
        message: "write-scope publisher jobs must not use run: steps",
      });
    }
  }
  return findings;
}

function checkWorkflowWithLlmJobs(
  file: string,
  lines: readonly string[],
  llmJobSpans: readonly JobSpan[],
): AgentWorkflowFinding[] {
  const findings: AgentWorkflowFinding[] = [];
  const preamble = workflowPreamble(lines);

  for (const trigger of DANGEROUS_TRIGGERS) {
    if (preamble.some((line) => line.trim() === trigger || line.includes(` ${trigger}`))) {
      findings.push({
        file,
        message: `workflows with LLM jobs must not use trigger ${trigger.replace(":", "")}`,
      });
    }
  }

  const permIssue = workflowPermissionsValid(preamble);
  if (permIssue !== null) {
    findings.push({ file, message: permIssue });
  }

  for (const span of llmJobSpans) {
    const slice = jobLines(lines, span);
    if (!hasConcurrency(preamble, slice)) {
      findings.push({
        file,
        line: span.startLine,
        message: "LLM workflows require concurrency at workflow or LLM job level",
      });
    }
  }
  return findings;
}

export function checkAgentWorkflowFile(file: string, yaml: string): {
  findings: AgentWorkflowFinding[];
  llmJobs: number;
} {
  const findings: AgentWorkflowFinding[] = [];
  const lines = yaml.split("\n");
  const jobs = listJobSpans(lines);

  let llmJobs = 0;
  let fileHasLlm = false;
  const llmJobSpans: JobSpan[] = [];

  for (const span of jobs) {
    const { findings: jobFindings, hasLlm } = checkLlmJob(file, lines, span);
    findings.push(...jobFindings);
    if (hasLlm) {
      llmJobs += 1;
      fileHasLlm = true;
      llmJobSpans.push(span);
    }
  }

  if (fileHasLlm) {
    findings.push(...checkWorkflowWithLlmJobs(file, lines, llmJobSpans));
    for (const span of jobs) {
      findings.push(...checkPublisherJob(file, lines, span));
    }
  }

  return { findings, llmJobs };
}

export function checkAgentWorkflows(workflowsDir: string): {
  findings: AgentWorkflowFinding[];
  llmJobCount: number;
} {
  const findings: AgentWorkflowFinding[] = [];
  let llmJobCount = 0;
  for (const path of listWorkflowFiles(workflowsDir)) {
    const yaml = readRequiredFile(path);
    const result = checkAgentWorkflowFile(path, yaml);
    llmJobCount += result.llmJobs;
    findings.push(...result.findings);
  }
  return { findings, llmJobCount };
}

function reportFindings(findings: readonly AgentWorkflowFinding[]): void {
  for (const finding of findings) {
    console.error(errorAnnotation(finding.file, finding.line, finding.message));
  }
}

export function runAssertAgentWorkflowsCli(_moduleUrl: string, argv: readonly string[]): number {
  const workflowsDir = parseWorkflowDirFromArgv(argv);
  const { findings, llmJobCount } = checkAgentWorkflows(workflowsDir);
  if (findings.length > 0) {
    reportFindings(findings);
    return 1;
  }
  console.log(`${llmJobCount} LLM jobs checked (${workflowsDir})`);
  return 0;
}

function isDirectExecution(moduleUrl: string, argvEntry: string | undefined): boolean {
  if (argvEntry === undefined) {
    return false;
  }
  return resolve(argvEntry) === fileURLToPath(moduleUrl);
}

if (isDirectExecution(import.meta.url, process.argv[1])) {
  process.exit(runAssertAgentWorkflowsCli(import.meta.url, process.argv));
}