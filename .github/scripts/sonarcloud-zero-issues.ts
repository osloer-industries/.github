#!/usr/bin/env node
/**
 * Wait for SonarCloud pull request analysis on the head commit, then fail when
 * OPEN or CONFIRMED issues remain (Sonar "Sonar way" quality gate ignores counts).
 */

import { fileURLToPath } from "node:url";
import { isRecord } from "./json-guards.ts";

export const DEFAULT_SONAR_HOST = "https://sonarcloud.io";

export type FetchLike = typeof fetch;

export interface SonarConfig {
  token: string;
  host: string;
  projectKey: string;
  pullRequestNumber: number;
  headSha: string;
  pollIntervalMs: number;
  deadlineMs: number;
  startedAtMs: number;
  organization: string;
  issuesMinPollsBeforeSettle: number;
  issuesSettlePolls: number;
  ceTaskId?: string;
}

export interface PullRequestAnalysis {
  key: string;
  analysisDate?: string;
  commit?: { sha?: string };
  status?: { qualityGateStatus?: string };
  branch?: string;
  base?: string;
}

export interface SonarIssue {
  key?: string;
  rule: string;
  severity: string;
  component: string;
  line?: number;
  message: string;
}

interface CeActivityTask {
  id?: string;
  status: string;
  type?: string;
  branch?: string;
  pullRequest?: string;
  componentKey?: string;
  errorMessage?: string;
}

interface CeTaskDetail {
  task?: {
    id?: string;
    status?: string;
    type?: string;
    errorMessage?: string;
    pullRequest?: string;
  };
}

function basicAuthHeader(token: string): string {
  const credentials = `${token}:`;
  return `Basic ${Buffer.from(credentials, "utf8").toString("base64")}`;
}

export function resolveProjectKey(
  explicit: string | undefined,
  organization: string,
  repositoryName: string,
): string {
  const trimmed = explicit?.trim() ?? "";
  if (trimmed.length > 0) {
    return trimmed;
  }
  return `${organization}_${repositoryName}`;
}

function failSonarConfig(message: string): never {
  console.error(message);
  process.exit(1);
  throw new Error(message);
}

function requireSonarToken(env: NodeJS.ProcessEnv): string {
  const token = (env.SONAR_TOKEN ?? "").trim();
  if (token.length === 0) {
    failSonarConfig(
      "::error::SONAR_TOKEN is required. Add an org or repository Actions secret with a SonarCloud token that can read issues for this project.",
    );
  }
  return token;
}

function requirePullRequestWorkflow(env: NodeJS.ProcessEnv): void {
  const eventName = (env.GITHUB_EVENT_NAME ?? "").trim();
  if (eventName !== "pull_request") {
    failSonarConfig(
      `::error::SonarCloud zero open issues runs only on pull_request events (got ${JSON.stringify(eventName)}).`,
    );
  }
}

function requirePositivePullRequestNumber(env: NodeJS.ProcessEnv): number {
  const pullRequestNumber = Number(env.PULL_REQUEST_NUMBER ?? "");
  if (!Number.isInteger(pullRequestNumber) || pullRequestNumber <= 0) {
    failSonarConfig(
      "::error::PULL_REQUEST_NUMBER must be a positive integer (set from github.event.pull_request.number).",
    );
  }
  return pullRequestNumber;
}

function requireHeadCommitSha(env: NodeJS.ProcessEnv): string {
  const headSha = (env.HEAD_SHA ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(headSha)) {
    failSonarConfig(
      "::error::HEAD_SHA must be the 40-character pull request head commit (github.event.pull_request.head.sha).",
    );
  }
  return headSha;
}

function requireRepositoryName(env: NodeJS.ProcessEnv): string {
  const repositoryName = (env.GITHUB_REPOSITORY_NAME ?? "").trim();
  if (repositoryName.length === 0) {
    failSonarConfig(
      "::error::GITHUB_REPOSITORY_NAME is required (github.event.repository.name from the caller).",
    );
  }
  return repositoryName;
}

function requirePositiveNumberEnv(
  env: NodeJS.ProcessEnv,
  key: string,
  defaultValue: string,
  errorLabel: string,
): number {
  const value = Number(env[key] ?? defaultValue);
  if (!Number.isFinite(value) || value <= 0) {
    failSonarConfig(`::error::${errorLabel} must be a positive number.`);
  }
  return value;
}

function optionalCeTaskId(env: NodeJS.ProcessEnv): string | undefined {
  const ceTaskIdRaw = (env.SONAR_CE_TASK_ID ?? "").trim();
  return ceTaskIdRaw.length > 0 ? ceTaskIdRaw : undefined;
}

export function parseConfigFromEnv(
  env: NodeJS.ProcessEnv,
  nowMs: number = Date.now(),
): SonarConfig {
  const token = requireSonarToken(env);
  requirePullRequestWorkflow(env);
  const pullRequestNumber = requirePositivePullRequestNumber(env);
  const headSha = requireHeadCommitSha(env);
  const organization = (env.SONAR_ORGANIZATION ?? "osloer-industries").trim();
  const repositoryName = requireRepositoryName(env);
  const timeoutMinutes = requirePositiveNumberEnv(
    env,
    "SONAR_WAIT_TIMEOUT_MINUTES",
    "20",
    "SONAR_WAIT_TIMEOUT_MINUTES",
  );
  const pollIntervalSeconds = requirePositiveNumberEnv(
    env,
    "SONAR_POLL_INTERVAL_SECONDS",
    "10",
    "SONAR_POLL_INTERVAL_SECONDS",
  );
  const issuesSettlePolls = parseIssueSettlePolls(env);
  const issuesMinPollsBeforeSettle = parseIssueMinPollsBeforeSettle(env);
  const ceTaskId = optionalCeTaskId(env);
  if (issuesMinPollsBeforeSettle < issuesSettlePolls) {
    failSonarConfig(
      "::error::SONAR_ISSUES_MIN_POLLS must be at least SONAR_ISSUES_SETTLE_POLLS so the gate cannot pass on the first stable empty snapshot.",
    );
  }

  const config: SonarConfig = {
    token,
    host: (env.SONAR_HOST ?? DEFAULT_SONAR_HOST).replace(/\/$/, ""),
    projectKey: resolveProjectKey(
      env.SONAR_PROJECT_KEY,
      organization,
      repositoryName,
    ),
    pullRequestNumber,
    headSha,
    pollIntervalMs: Math.round(pollIntervalSeconds * 1000),
    startedAtMs: nowMs,
    deadlineMs: nowMs + Math.round(timeoutMinutes * 60 * 1000),
    organization,
    issuesSettlePolls,
    issuesMinPollsBeforeSettle,
  };
  if (ceTaskId !== undefined) {
    return { ...config, ceTaskId };
  }
  return config;
}

async function sonarGetJson(
  host: string,
  token: string,
  path: string,
  fetchImpl: FetchLike,
): Promise<unknown> {
  const url = `${host}${path}`;
  const response = await fetchImpl(url, {
    headers: {
      Accept: "application/json",
      Authorization: basicAuthHeader(token),
    },
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(
      `SonarCloud API ${path} returned HTTP ${response.status}: ${text.slice(0, 500)}`,
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`SonarCloud API ${path} returned invalid JSON`);
  }
}

function parseCeTaskDetail(value: unknown): CeTaskDetail {
  if (!isRecord(value)) {
    return {};
  }
  const taskValue = value.task;
  if (!isRecord(taskValue)) {
    return {};
  }
  const task: NonNullable<CeTaskDetail["task"]> = {};
  if (typeof taskValue.id === "string") {
    task.id = taskValue.id;
  }
  if (typeof taskValue.status === "string") {
    task.status = taskValue.status;
  }
  if (typeof taskValue.type === "string") {
    task.type = taskValue.type;
  }
  if (typeof taskValue.errorMessage === "string") {
    task.errorMessage = taskValue.errorMessage;
  }
  if (typeof taskValue.pullRequest === "string") {
    task.pullRequest = taskValue.pullRequest;
  }
  return { task };
}

function issuesPageTotal(data: unknown): number {
  if (!isRecord(data)) {
    return 0;
  }
  if (typeof data.total === "number") {
    return data.total;
  }
  const paging = data.paging;
  if (isRecord(paging) && typeof paging.total === "number") {
    return paging.total;
  }
  return 0;
}

function issuesFromPage(data: unknown): SonarIssue[] {
  if (!isRecord(data)) {
    return [];
  }
  const issues = data.issues;
  return Array.isArray(issues) ? issues : [];
}

export async function listProjectPullRequests(
  config: Pick<SonarConfig, "host" | "token" | "projectKey">,
  fetchImpl: FetchLike,
): Promise<PullRequestAnalysis[]> {
  const path = `/api/project_pull_requests/list?project=${encodeURIComponent(config.projectKey)}`;
  const data = await sonarGetJson(config.host, config.token, path, fetchImpl);
  if (!isRecord(data)) {
    return [];
  }
  return Array.isArray(data.pullRequests) ? data.pullRequests : [];
}

export async function fetchCeActivity(
  config: Pick<SonarConfig, "host" | "token" | "projectKey">,
  fetchImpl: FetchLike,
): Promise<CeActivityTask[]> {
  const path =
    `/api/ce/activity?component=${encodeURIComponent(config.projectKey)}` +
    "&type=REPORT&ps=20";
  const data = await sonarGetJson(config.host, config.token, path, fetchImpl);
  if (!isRecord(data)) {
    return [];
  }
  return Array.isArray(data.tasks) ? data.tasks : [];
}

export function findPullRequestForKey(
  pullRequests: PullRequestAnalysis[],
  pullRequestNumber: number,
): PullRequestAnalysis | undefined {
  const key = String(pullRequestNumber);
  return pullRequests.find((entry) => entry.key === key);
}

export function analysisMatchesHead(
  pullRequest: PullRequestAnalysis,
  headSha: string,
): boolean {
  const sha = pullRequest.commit?.sha?.trim().toLowerCase() ?? "";
  return sha.length > 0 && sha === headSha.toLowerCase();
}

export function latestFailedCeForPullRequest(
  tasks: CeActivityTask[],
  pullRequestNumber: number,
): CeActivityTask | undefined {
  const key = String(pullRequestNumber);
  for (const task of tasks) {
    if (task.pullRequest !== key) {
      continue;
    }
    const status = (task.status ?? "").toUpperCase();
    if (status === "FAILED" || status === "CANCELED") {
      return task;
    }
    // CE activity is newest-first; only the latest task for this PR matters.
    return undefined;
  }
  return undefined;
}

export function normalizeCeStatus(status: string | undefined): string {
  return (status ?? "").trim().toUpperCase();
}

export function isTerminalCeStatus(status: string | undefined): boolean {
  const normalized = normalizeCeStatus(status);
  return (
    normalized === "SUCCESS" ||
    normalized === "FAILED" ||
    normalized === "CANCELED"
  );
}

export function hasInProgressCeForPullRequest(
  tasks: CeActivityTask[],
  pullRequestNumber: number,
): boolean {
  const key = String(pullRequestNumber);
  for (const task of tasks) {
    if (task.pullRequest !== key) {
      continue;
    }
    const normalized = normalizeCeStatus(task.status);
    if (normalized === "PENDING" || normalized === "IN_PROGRESS") {
      return true;
    }
  }
  return false;
}

export function findSuccessfulReportCeTaskForPullRequest(
  tasks: CeActivityTask[],
  pullRequestNumber: number,
): CeActivityTask | undefined {
  const key = String(pullRequestNumber);
  for (const task of tasks) {
    if (task.pullRequest !== key) {
      continue;
    }
    const type = (task.type ?? "REPORT").toUpperCase();
    if (type !== "REPORT") {
      continue;
    }
    if (normalizeCeStatus(task.status) === "SUCCESS") {
      return task;
    }
  }
  return undefined;
}

export function findCeTaskIdForPullRequest(
  tasks: CeActivityTask[],
  pullRequestNumber: number,
): string | undefined {
  const key = String(pullRequestNumber);
  for (const task of tasks) {
    if (task.pullRequest !== key) {
      continue;
    }
    const id = task.id?.trim() ?? "";
    if (id.length > 0) {
      return id;
    }
  }
  return undefined;
}

export async function fetchCeTask(
  config: Pick<SonarConfig, "host" | "token">,
  taskId: string,
  fetchImpl: FetchLike,
): Promise<CeTaskDetail> {
  const path = `/api/ce/task?id=${encodeURIComponent(taskId)}`;
  const data = await sonarGetJson(config.host, config.token, path, fetchImpl);
  return parseCeTaskDetail(data);
}

export function assertCeTaskSucceeded(
  pullRequestNumber: number,
  status: string | undefined,
  errorMessage?: string,
): void {
  const normalized = normalizeCeStatus(status);
  if (normalized === "SUCCESS") {
    return;
  }
  const detail = errorMessage?.trim() || "no error message";
  throw new Error(
    `SonarCloud compute-engine task for pull request ${pullRequestNumber} ended with status ${normalized || "UNKNOWN"}: ${detail}`,
  );
}

export function issueSetFingerprint(issues: readonly SonarIssue[]): string {
  return issues
    .map((issue) => issue.key ?? `${issue.rule}:${issue.component}:${issue.line ?? 0}`)
    .toSorted((a, b) => a.localeCompare(b))
    .join("\n");
}

export interface WaitOptions {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

function logPullRequestAnalysisWait(
  config: SonarConfig,
  entry: PullRequestAnalysis | undefined,
): void {
  if (entry) {
    const seenSha = entry.commit?.sha ?? "(none)";
    console.log(
      `Waiting for SonarCloud to finish analysing head ${config.headSha}; latest PR analysis commit is ${seenSha}.`,
    );
    return;
  }
  console.log(
    `Waiting for SonarCloud to register pull request ${config.pullRequestNumber} on project ${config.projectKey}.`,
  );
}

function logHeadRegisteredCeWait(
  config: SonarConfig,
  ceTasks: CeActivityTask[],
): void {
  if (hasInProgressCeForPullRequest(ceTasks, config.pullRequestNumber)) {
    console.log(
      `SonarCloud PR #${config.pullRequestNumber} head commit is registered but compute engine is still running.`,
    );
    return;
  }
  console.log(
    `SonarCloud PR #${config.pullRequestNumber} head commit ${config.headSha} is registered; waiting for compute-engine SUCCESS before reading issues.`,
  );
}

async function resolveAnalysisWhenHeadMatches(
  config: SonarConfig,
  entry: PullRequestAnalysis,
  ceTasks: CeActivityTask[],
  fetchImpl: FetchLike,
): Promise<PullRequestAnalysis | null> {
  if (findSuccessfulReportCeTaskForPullRequest(ceTasks, config.pullRequestNumber)) {
    console.log(
      `SonarCloud PR #${config.pullRequestNumber} has a successful REPORT compute-engine task for commit ${config.headSha}.`,
    );
    return entry;
  }

  const taskId =
    config.ceTaskId ?? findCeTaskIdForPullRequest(ceTasks, config.pullRequestNumber);
  if (!taskId) {
    logHeadRegisteredCeWait(config, ceTasks);
    return null;
  }

  const detail = await fetchCeTask(config, taskId, fetchImpl);
  const status = detail.task?.status;
  if (normalizeCeStatus(status) === "SUCCESS") {
    console.log(
      `SonarCloud compute-engine task ${taskId} succeeded for PR #${config.pullRequestNumber} at commit ${config.headSha}.`,
    );
    return entry;
  }
  if (isTerminalCeStatus(status)) {
    assertCeTaskSucceeded(
      config.pullRequestNumber,
      status,
      detail.task?.errorMessage,
    );
  }
  console.log(
    `SonarCloud compute-engine task ${taskId} status is ${status ?? "unknown"}; waiting for SUCCESS.`,
  );
  return null;
}

async function waitForPullRequestAnalysisOnce(
  config: SonarConfig,
  fetchImpl: FetchLike,
  sleepFn: (ms: number) => Promise<void>,
  nowFn: () => number,
): Promise<PullRequestAnalysis | null> {
  if (nowFn() >= config.deadlineMs) {
    return null;
  }

  const pullRequests = await listProjectPullRequests(config, fetchImpl);
  const entry = findPullRequestForKey(pullRequests, config.pullRequestNumber);

  const ceTasks = await fetchCeActivity(config, fetchImpl);
  const failed = latestFailedCeForPullRequest(ceTasks, config.pullRequestNumber);
  if (failed) {
    const detail = failed.errorMessage?.trim() || "no error message";
    throw new Error(
      `SonarCloud compute engine task for pull request ${config.pullRequestNumber} ended with status ${failed.status}: ${detail}`,
    );
  }

  if (entry && analysisMatchesHead(entry, config.headSha)) {
    const ready = await resolveAnalysisWhenHeadMatches(
      config,
      entry,
      ceTasks,
      fetchImpl,
    );
    if (ready !== null) {
      return ready;
    }
  }

  logPullRequestAnalysisWait(config, entry);

  await sleepFn(config.pollIntervalMs);
  return waitForPullRequestAnalysisOnce(config, fetchImpl, sleepFn, nowFn);
}

export async function waitForPullRequestAnalysis(
  config: SonarConfig,
  fetchImpl: FetchLike,
  options: WaitOptions = {},
): Promise<PullRequestAnalysis> {
  const sleepFn =
    options.sleep ??
    ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const nowFn = options.now ?? (() => Date.now());
  const entry = await waitForPullRequestAnalysisOnce(
    config,
    fetchImpl,
    sleepFn,
    nowFn,
  );
  if (entry !== null) {
    return entry;
  }

  const waitedMinutes = Math.max(
    1,
    Math.round((config.deadlineMs - config.startedAtMs) / 60000),
  );
  throw new Error(
    `Timed out after ${waitedMinutes} minute(s) waiting for SonarCloud analysis of PR #${config.pullRequestNumber} at commit ${config.headSha}. Ensure SonarCloud analyses pull requests for this repository (CI scanner and/or automatic analysis).`,
  );
}

export function stripComponentPath(
  projectKey: string,
  component: string,
): string {
  const prefix = `${projectKey}:`;
  if (component.startsWith(prefix)) {
    return component.slice(prefix.length);
  }
  return component;
}

export function sonarIssuesPageUrl(
  host: string,
  projectKey: string,
  pullRequestNumber: number,
): string {
  return (
    `${host}/project/issues?id=${encodeURIComponent(projectKey)}` +
    `&pullRequest=${encodeURIComponent(String(pullRequestNumber))}`
  );
}

export function issuesSearchPath(
  config: Pick<
    SonarConfig,
    "host" | "projectKey" | "pullRequestNumber" | "organization"
  >,
  page: number,
  pageSize: number,
): string {
  return (
    `/api/issues/search?organization=${encodeURIComponent(config.organization)}` +
    `&componentKeys=${encodeURIComponent(config.projectKey)}` +
    `&pullRequest=${encodeURIComponent(String(config.pullRequestNumber))}` +
    "&issueStatuses=OPEN,CONFIRMED" +
    "&resolved=false" +
    `&ps=${pageSize}&p=${page}`
  );
}

async function fetchOpenIssuesPage(
  config: Pick<
    SonarConfig,
    "host" | "token" | "projectKey" | "pullRequestNumber" | "organization"
  >,
  fetchImpl: FetchLike,
  page: number,
  pageSize: number,
  collected: SonarIssue[],
  knownTotal: number | undefined,
): Promise<SonarIssue[]> {
  const path = issuesSearchPath(config, page, pageSize);
  const data = await sonarGetJson(config.host, config.token, path, fetchImpl);
  const total = issuesPageTotal(data);
  const issues = issuesFromPage(data);
  const nextCollected = [...collected, ...issues];
  const resolvedTotal = knownTotal ?? total;
  if (issues.length === 0 || nextCollected.length >= resolvedTotal) {
    return nextCollected;
  }
  return fetchOpenIssuesPage(
    config,
    fetchImpl,
    page + 1,
    pageSize,
    nextCollected,
    resolvedTotal,
  );
}

export async function fetchOpenIssues(
  config: Pick<
    SonarConfig,
    "host" | "token" | "projectKey" | "pullRequestNumber" | "organization"
  >,
  fetchImpl: FetchLike,
): Promise<SonarIssue[]> {
  return fetchOpenIssuesPage(config, fetchImpl, 1, 500, [], undefined);
}

const DEFAULT_ISSUE_SETTLE_POLLS = 3;
const DEFAULT_ISSUE_MIN_POLLS = 3;
function parseIssueSettlePolls(env: NodeJS.ProcessEnv): number {
  const raw = Number(env.SONAR_ISSUES_SETTLE_POLLS ?? String(DEFAULT_ISSUE_SETTLE_POLLS));
  if (!Number.isInteger(raw) || raw < 1) {
    failSonarConfig(
      `::error::SONAR_ISSUES_SETTLE_POLLS must be a positive integer (got ${JSON.stringify(env.SONAR_ISSUES_SETTLE_POLLS)}).`,
    );
  }
  return raw;
}

function parseIssueMinPollsBeforeSettle(env: NodeJS.ProcessEnv): number {
  const raw = Number(env.SONAR_ISSUES_MIN_POLLS ?? String(DEFAULT_ISSUE_MIN_POLLS));
  if (!Number.isInteger(raw) || raw < 1) {
    failSonarConfig(
      `::error::SONAR_ISSUES_MIN_POLLS must be a positive integer (got ${JSON.stringify(env.SONAR_ISSUES_MIN_POLLS)}).`,
    );
  }
  return raw;
}

interface IssueSettleState {
  stableReads: number;
  lastFingerprint: string;
  pollsCompleted: number;
}

export async function fetchOpenIssuesWhenSettled(
  config: SonarConfig,
  fetchImpl: FetchLike,
  options: WaitOptions & {
    settlePolls?: number;
    minPollsBeforeSettle?: number;
  } = {},
): Promise<SonarIssue[]> {
  const sleepFn =
    options.sleep ??
    ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const nowFn = options.now ?? (() => Date.now());
  const settlePolls = options.settlePolls ?? config.issuesSettlePolls;
  const minPollsBeforeSettle =
    options.minPollsBeforeSettle ?? config.issuesMinPollsBeforeSettle;

  const pollOnce = async (
    state: IssueSettleState,
  ): Promise<SonarIssue[]> => {
    if (nowFn() >= config.deadlineMs) {
      throw new Error(
        `Timed out waiting for SonarCloud open-issue index to stabilise on PR #${config.pullRequestNumber}.`,
      );
    }

    const issues = await fetchOpenIssues(config, fetchImpl);
    const pollsCompleted = state.pollsCompleted + 1;
    const fingerprint = issueSetFingerprint(issues);

    if (fingerprint === state.lastFingerprint) {
      const stableReads = state.stableReads + 1;
      if (stableReads >= settlePolls && pollsCompleted >= minPollsBeforeSettle) {
        console.log(
          `SonarCloud open-issue list stable across ${settlePolls} poll(s) after ${pollsCompleted} poll(s) (${issues.length} issue(s)).`,
        );
        return issues;
      }
      await sleepFn(config.pollIntervalMs);
      return pollOnce({
        stableReads,
        lastFingerprint: state.lastFingerprint,
        pollsCompleted,
      });
    }

    console.log(
      `SonarCloud open-issue count changed (${issues.length}); waiting for issue index to settle.`,
    );
    await sleepFn(config.pollIntervalMs);
    return pollOnce({
      stableReads: 1,
      lastFingerprint: fingerprint,
      pollsCompleted,
    });
  };

  return pollOnce({
    stableReads: 0,
    lastFingerprint: "",
    pollsCompleted: 0,
  });
}

export function printIssues(
  config: SonarConfig,
  issues: SonarIssue[],
): void {
  const pageUrl = sonarIssuesPageUrl(
    config.host,
    config.projectKey,
    config.pullRequestNumber,
  );
  console.error(`::error::SonarCloud reports ${issues.length} open issue(s) on this pull request.`);
  console.error(`Issues in SonarCloud: ${pageUrl}`);
  for (const issue of issues) {
    const file = stripComponentPath(config.projectKey, issue.component ?? "");
    const line = issue.line ?? "?";
    const rule = issue.rule ?? "unknown-rule";
    const severity = issue.severity ?? "UNKNOWN";
    const message = (issue.message ?? "").replace(/\s+/g, " ").trim();
    console.error(`  [${severity}] ${rule} — ${file}:${line} — ${message}`);
  }
}

export interface RunSonarZeroIssuesGateOptions extends WaitOptions {
  settlePolls?: number;
  minPollsBeforeSettle?: number;
}

export async function runSonarZeroIssuesGate(
  config: SonarConfig,
  fetchImpl: FetchLike = fetch,
  waitOptions: RunSonarZeroIssuesGateOptions = {},
): Promise<number> {
  await waitForPullRequestAnalysis(config, fetchImpl, waitOptions);
  const issues = await fetchOpenIssuesWhenSettled(config, fetchImpl, waitOptions);
  if (issues.length === 0) {
    console.log(
      `SonarCloud zero open issues: no OPEN or CONFIRMED issues on PR #${config.pullRequestNumber}.`,
    );
    return 0;
  }
  printIssues(config, issues);
  return 1;
}

async function main(): Promise<number> {
  const config = parseConfigFromEnv(process.env);
  return runSonarZeroIssuesGate(config);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exit(await main());
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`::error::${JSON.stringify(message)}`);
    process.exit(1);
  }
}
