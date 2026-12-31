#!/usr/bin/env node
/**
 * Fail closed unless every entry in the GitHub Actions `needs` context is result success.
 * Selective `skipped` results are allowed for event-scoped jobs, workflow-only gates, Markdown-only Sonar jobs, fleet-adoption-doc path scope, docs-only CI, CodeQL off draft PRs, and sonar-analyze on merge_group only.
 */

import { fileURLToPath } from "node:url";

export const ALLOWED_NEEDS_RESULTS = new Set(["success"]);

/** Default caller `needs` job id for SonarCloud zero-open-issues (override via SONAR_ZERO_ISSUES_JOB). */
export const DEFAULT_SONAR_ZERO_ISSUES_JOB_ID = "sonar-zero-open-issues";
export const DEFAULT_PR_WHY_SECTION_JOB_ID = "pr-why-section";
export const DEFAULT_SONAR_ANALYZE_JOB_ID = "sonar-analyze";
export const DEFAULT_CODEQL_JOB_ID = "codeql";
export const DEFAULT_WORKFLOW_SECURITY_JOB_ID = "workflow-security";
export const DEFAULT_FLEET_ADOPTION_DOC_JOB_ID = "fleet-adoption-doc";
export const DEFAULT_CI_PATHS_SCOPE_JOB_ID = "ci-paths-scope";
export const DEFAULT_CI_PASSED_JOB_ID = "ci-passed";

export interface NeedsJobEntry {
  result: string;
  outputs?: Record<string, string>;
}

export type NeedsMap = Record<string, NeedsJobEntry>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseNeedsEntry(value: unknown): NeedsJobEntry | null {
  if (!isRecord(value)) {
    return null;
  }
  const result = value["result"];
  if (typeof result !== "string") {
    return null;
  }
  const outputs = value["outputs"];
  if (outputs === undefined) {
    return { result };
  }
  if (!isRecord(outputs)) {
    return null;
  }
  const mapped: Record<string, string> = {};
  for (const [key, outputValue] of Object.entries(outputs)) {
    if (typeof outputValue !== "string") {
      return null;
    }
    mapped[key] = outputValue;
  }
  return { result, outputs: mapped };
}

export function parseSingleJobIdEnv(
  raw: string | undefined,
  defaultId: string,
  envName: string,
): string {
  const trimmed = raw?.trim() ?? "";
  if (trimmed.length === 0) {
    return defaultId;
  }
  if (trimmed.includes(",")) {
    throw new Error(`${envName} must be a single job id (commas are not allowed)`);
  }
  return trimmed;
}

/** @deprecated alias for Sonar job parsing */
export function parseSonarZeroIssuesJobId(raw: string | undefined): string {
  return parseSingleJobIdEnv(raw, DEFAULT_SONAR_ZERO_ISSUES_JOB_ID, "SONAR_ZERO_ISSUES_JOB");
}

export function parseNeedsJson(raw: string): NeedsMap {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error("NEEDS_JSON is empty");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error("NEEDS_JSON is not valid JSON");
  }
  if (!isRecord(parsed)) {
    throw new Error("NEEDS_JSON must be a JSON object");
  }
  const needs: NeedsMap = {};
  for (const [jobId, entryValue] of Object.entries(parsed)) {
    const entry = parseNeedsEntry(entryValue);
    if (entry === null) {
      throw new Error(`NEEDS_JSON entry for ${jobId} is invalid`);
    }
    needs[jobId] = entry;
  }
  return needs;
}

export function isDocsOnlyCiScope(needs: NeedsMap, ciPathsScopeJobId: string): boolean {
  const entry = needs[ciPathsScopeJobId];
  if (entry?.result !== "success") {
    return false;
  }
  return entry.outputs?.["run-full-ci"] === "false";
}

export function isWorkflowOnlyCiScope(needs: NeedsMap, ciPathsScopeJobId: string): boolean {
  const entry = needs[ciPathsScopeJobId];
  if (entry?.result !== "success") {
    return false;
  }
  return (
    entry.outputs?.["workflows-changed"] === "true" &&
    entry.outputs?.["product-code-changed"] === "false"
  );
}

function skippedAllowedWhenOffPullRequest(
  jobId: string,
  eventName: string | undefined,
  expectedJobId: string,
): boolean {
  if (jobId !== expectedJobId) {
    return false;
  }
  if (eventName === "pull_request") {
    return false;
  }
  return eventName !== undefined && eventName.length > 0;
}

function skippedAllowedForSonarJob(
  jobId: string,
  eventName: string | undefined,
  sonarZeroIssuesJobId: string,
): boolean {
  return skippedAllowedWhenOffPullRequest(jobId, eventName, sonarZeroIssuesJobId);
}

function skippedAllowedForPrWhySectionJob(
  jobId: string,
  eventName: string | undefined,
): boolean {
  return skippedAllowedWhenOffPullRequest(jobId, eventName, DEFAULT_PR_WHY_SECTION_JOB_ID);
}

function skippedAllowedForSonarAnalyzeOnMergeGroup(
  jobId: string,
  eventName: string | undefined,
): boolean {
  if (jobId !== DEFAULT_SONAR_ANALYZE_JOB_ID) {
    return false;
  }
  return eventName === "merge_group";
}

function skippedAllowedForCodeqlJob(
  jobId: string,
  eventName: string | undefined,
  codeqlJobId: string,
  needs: NeedsMap,
  ciPathsScopeJobId: string,
): boolean {
  if (jobId !== codeqlJobId) {
    return false;
  }
  if (eventName === "pull_request") {
    const entry = needs[ciPathsScopeJobId];
    if (entry?.result === "success" && entry.outputs?.["run-codeql"] === "false") {
      return true;
    }
    return false;
  }
  if (isDocsOnlyCiScope(needs, ciPathsScopeJobId)) {
    return true;
  }
  return false;
}

function skippedAllowedForWorkflowSecurityJob(
  jobId: string,
  workflowSecurityJobId: string,
): boolean {
  return jobId === workflowSecurityJobId;
}

function skippedAllowedForFleetAdoptionDocJob(
  jobId: string,
  eventName: string | undefined,
  needs: NeedsMap,
  ciPathsScopeJobId: string,
  fleetAdoptionDocJobId: string,
): boolean {
  if (jobId !== fleetAdoptionDocJobId) {
    return false;
  }
  const scope = needs[ciPathsScopeJobId];
  if (scope?.result !== "success") {
    return false;
  }
  if (eventName === "pull_request") {
    return scope.outputs?.["workflows-changed"] === "false";
  }
  if (eventName === "push" || eventName === "schedule" || eventName === "merge_group") {
    return scope.outputs?.["run-full-ci"] === "false";
  }
  return false;
}

function isMarkdownOnlyCiScope(needs: NeedsMap, ciPathsScopeJobId: string): boolean {
  const entry = needs[ciPathsScopeJobId];
  return entry?.result === "success" && entry.outputs?.["markdown-only"] === "true";
}

function skippedAllowedForNoCodeSonarJobs(
  jobId: string,
  eventName: string | undefined,
  needs: NeedsMap,
  ciPathsScopeJobId: string,
  sonarZeroIssuesJobId: string,
): boolean {
  if (eventName !== "pull_request") {
    return false;
  }
  if (
    !isWorkflowOnlyCiScope(needs, ciPathsScopeJobId) &&
    !isMarkdownOnlyCiScope(needs, ciPathsScopeJobId)
  ) {
    return false;
  }
  return jobId === sonarZeroIssuesJobId || jobId === DEFAULT_SONAR_ANALYZE_JOB_ID;
}

function skippedAllowedForDocsOnlyExemptions(
  jobId: string,
  needs: NeedsMap,
  ciPathsScopeJobId: string,
  ciPassedJobId: string,
): boolean {
  if (!isDocsOnlyCiScope(needs, ciPathsScopeJobId)) {
    return false;
  }
  if (jobId === ciPathsScopeJobId || jobId === ciPassedJobId) {
    return false;
  }
  return true;
}

interface SkippedResultContext {
  jobId: string;
  needs: NeedsMap;
  eventName: string | undefined;
  jobIds: CiPassedGateJobIds;
}

function skippedResultAllowed(context: SkippedResultContext): boolean {
  const { jobId, needs, eventName, jobIds } = context;
  return (
    skippedAllowedForSonarJob(jobId, eventName, jobIds.sonarZeroIssuesJobId) ||
    skippedAllowedForPrWhySectionJob(jobId, eventName) ||
    skippedAllowedForSonarAnalyzeOnMergeGroup(jobId, eventName) ||
    skippedAllowedForCodeqlJob(jobId, eventName, jobIds.codeqlJobId, needs, jobIds.ciPathsScopeJobId) ||
    skippedAllowedForWorkflowSecurityJob(jobId, jobIds.workflowSecurityJobId) ||
    skippedAllowedForFleetAdoptionDocJob(
      jobId,
      eventName,
      needs,
      jobIds.ciPathsScopeJobId,
      jobIds.fleetAdoptionDocJobId,
    ) ||
    skippedAllowedForNoCodeSonarJobs(
      jobId,
      eventName,
      needs,
      jobIds.ciPathsScopeJobId,
      jobIds.sonarZeroIssuesJobId,
    ) ||
    skippedAllowedForDocsOnlyExemptions(
      jobId,
      needs,
      jobIds.ciPathsScopeJobId,
      jobIds.ciPassedJobId,
    )
  );
}

export interface CiPassedGateJobIds {
  sonarZeroIssuesJobId: string;
  codeqlJobId: string;
  workflowSecurityJobId: string;
  fleetAdoptionDocJobId: string;
  ciPathsScopeJobId: string;
  ciPassedJobId: string;
}

export function parseCiPassedGateJobIds(env: {
  sonarZeroIssuesJob?: string;
  codeqlJob?: string;
  workflowSecurityJob?: string;
  fleetAdoptionDocJob?: string;
  ciPathsScopeJob?: string;
  ciPassedJob?: string;
}): CiPassedGateJobIds {
  return {
    sonarZeroIssuesJobId: parseSingleJobIdEnv(
      env.sonarZeroIssuesJob,
      DEFAULT_SONAR_ZERO_ISSUES_JOB_ID,
      "SONAR_ZERO_ISSUES_JOB",
    ),
    codeqlJobId: parseSingleJobIdEnv(env.codeqlJob, DEFAULT_CODEQL_JOB_ID, "CODEQL_JOB"),
    workflowSecurityJobId: parseSingleJobIdEnv(
      env.workflowSecurityJob,
      DEFAULT_WORKFLOW_SECURITY_JOB_ID,
      "WORKFLOW_SECURITY_JOB",
    ),
    fleetAdoptionDocJobId: parseSingleJobIdEnv(
      env.fleetAdoptionDocJob,
      DEFAULT_FLEET_ADOPTION_DOC_JOB_ID,
      "FLEET_ADOPTION_DOC_JOB",
    ),
    ciPathsScopeJobId: parseSingleJobIdEnv(
      env.ciPathsScopeJob,
      DEFAULT_CI_PATHS_SCOPE_JOB_ID,
      "CI_PATHS_SCOPE_JOB",
    ),
    ciPassedJobId: parseSingleJobIdEnv(
      env.ciPassedJob,
      DEFAULT_CI_PASSED_JOB_ID,
      "CI_PASSED_JOB",
    ),
  };
}

function resolveCiPassedGateJobIds(
  sonarZeroIssuesJobId: string,
  partial: Partial<CiPassedGateJobIds>,
): CiPassedGateJobIds {
  return {
    sonarZeroIssuesJobId,
    codeqlJobId: partial.codeqlJobId ?? DEFAULT_CODEQL_JOB_ID,
    workflowSecurityJobId: partial.workflowSecurityJobId ?? DEFAULT_WORKFLOW_SECURITY_JOB_ID,
    fleetAdoptionDocJobId: partial.fleetAdoptionDocJobId ?? DEFAULT_FLEET_ADOPTION_DOC_JOB_ID,
    ciPathsScopeJobId: partial.ciPathsScopeJobId ?? DEFAULT_CI_PATHS_SCOPE_JOB_ID,
    ciPassedJobId: partial.ciPassedJobId ?? DEFAULT_CI_PASSED_JOB_ID,
  };
}

export function findNeedsFailures(
  needs: NeedsMap,
  eventName?: string,
  sonarZeroIssuesJobId: string = DEFAULT_SONAR_ZERO_ISSUES_JOB_ID,
  jobIds: Partial<CiPassedGateJobIds> = {},
): string[] {
  const resolved = resolveCiPassedGateJobIds(sonarZeroIssuesJobId, jobIds);

  const failures: string[] = [];
  const entries = Object.entries(needs);
  if (entries.length === 0) {
    failures.push("needs context has no jobs (misconfigured ci-passed gate)");
    return failures;
  }
  for (const [jobId, entry] of entries) {
    const result = (entry?.result ?? "").trim();
    if (result.length === 0) {
      failures.push(`${jobId}: missing result`);
      continue;
    }
    if (
      result === "skipped" &&
      skippedResultAllowed({ jobId, needs, eventName, jobIds: resolved })
    ) {
      continue;
    }
    if (!ALLOWED_NEEDS_RESULTS.has(result)) {
      failures.push(`${jobId}: ${result}`);
    }
  }
  return failures;
}

function formatCaughtError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  return JSON.stringify(error);
}

export function runCiPassedGate(
  needsJson: string,
  eventName?: string,
  sonarZeroIssuesJobRaw?: string,
  extraJobIds: Partial<CiPassedGateJobIds> = {},
): number {
  const jobIdEnv: {
    sonarZeroIssuesJob?: string;
    codeqlJob?: string;
    workflowSecurityJob?: string;
    fleetAdoptionDocJob?: string;
    ciPathsScopeJob?: string;
    ciPassedJob?: string;
  } = {};
  if (sonarZeroIssuesJobRaw !== undefined) {
    jobIdEnv.sonarZeroIssuesJob = sonarZeroIssuesJobRaw;
  }
  if (extraJobIds.codeqlJobId !== undefined) {
    jobIdEnv.codeqlJob = extraJobIds.codeqlJobId;
  }
  if (extraJobIds.workflowSecurityJobId !== undefined) {
    jobIdEnv.workflowSecurityJob = extraJobIds.workflowSecurityJobId;
  }
  if (extraJobIds.fleetAdoptionDocJobId !== undefined) {
    jobIdEnv.fleetAdoptionDocJob = extraJobIds.fleetAdoptionDocJobId;
  }
  if (extraJobIds.ciPathsScopeJobId !== undefined) {
    jobIdEnv.ciPathsScopeJob = extraJobIds.ciPathsScopeJobId;
  }
  if (extraJobIds.ciPassedJobId !== undefined) {
    jobIdEnv.ciPassedJob = extraJobIds.ciPassedJobId;
  }

  let jobIds: CiPassedGateJobIds;
  try {
    jobIds = parseCiPassedGateJobIds(jobIdEnv);
  } catch (error: unknown) {
    console.error(`::error::${formatCaughtError(error)}`);
    return 1;
  }

  let needs: NeedsMap;
  try {
    needs = parseNeedsJson(needsJson);
  } catch (error: unknown) {
    console.error(`::error::${formatCaughtError(error)}`);
    return 1;
  }

  const failures = findNeedsFailures(needs, eventName, jobIds.sonarZeroIssuesJobId, jobIds);
  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`::error::Required job did not succeed: ${failure}`);
    }
    console.error(
      "::error::ci-passed gate failed: skipped, cancelled, and failed upstream jobs block merge.",
    );
    return 1;
  }

  console.log("ci-passed: all required jobs succeeded.");
  return 0;
}

function main(): void {
  const needsJson = process.env.NEEDS_JSON ?? "";
  const eventName = process.env.GITHUB_EVENT_NAME;
  const sonarZeroIssuesJobRaw = process.env.SONAR_ZERO_ISSUES_JOB;
  const codeqlJob = process.env.CODEQL_JOB;
  const workflowSecurityJob = process.env.WORKFLOW_SECURITY_JOB;
  const fleetAdoptionDocJob = process.env.FLEET_ADOPTION_DOC_JOB;
  const ciPathsScopeJob = process.env.CI_PATHS_SCOPE_JOB;
  const ciPassedJob = process.env.CI_PASSED_JOB;
  const jobIdEnv: {
    sonarZeroIssuesJob?: string;
    codeqlJob?: string;
    workflowSecurityJob?: string;
    fleetAdoptionDocJob?: string;
    ciPathsScopeJob?: string;
    ciPassedJob?: string;
  } = {};
  if (sonarZeroIssuesJobRaw !== undefined) {
    jobIdEnv.sonarZeroIssuesJob = sonarZeroIssuesJobRaw;
  }
  if (codeqlJob !== undefined) {
    jobIdEnv.codeqlJob = codeqlJob;
  }
  if (workflowSecurityJob !== undefined) {
    jobIdEnv.workflowSecurityJob = workflowSecurityJob;
  }
  if (fleetAdoptionDocJob !== undefined) {
    jobIdEnv.fleetAdoptionDocJob = fleetAdoptionDocJob;
  }
  if (ciPathsScopeJob !== undefined) {
    jobIdEnv.ciPathsScopeJob = ciPathsScopeJob;
  }
  if (ciPassedJob !== undefined) {
    jobIdEnv.ciPassedJob = ciPassedJob;
  }

  let jobIds: CiPassedGateJobIds;
  try {
    jobIds = parseCiPassedGateJobIds(jobIdEnv);
  } catch (error: unknown) {
    console.error(`::error::${formatCaughtError(error)}`);
    process.exit(1);
  }

  process.exit(runCiPassedGate(needsJson, eventName, jobIds.sonarZeroIssuesJobId, jobIds));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}