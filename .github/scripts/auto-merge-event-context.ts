#!/usr/bin/env node
/**
 * Resolve pull request fields for auto-merge across pull_request, pull_request_review,
 * and workflow_run events (and workflow_call callers that forward those events).
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export interface PullRequestEventFields {
  number: number;
  authorLogin: string;
  headRef: string;
  headSha: string;
  draft: boolean;
  body: string;
}

interface GithubUserLike {
  login?: string;
}

export interface GithubPullRequestLike {
  number?: number;
  draft?: boolean;
  body?: string | null;
  user?: GithubUserLike;
  head?: { ref?: string; sha?: string };
}

interface GithubEventPayload {
  pull_request?: GithubPullRequestLike;
  workflow_run?: {
    conclusion?: string;
    event?: string;
    name?: string;
    pull_requests?: GithubPullRequestLike[];
  };
}

const GH_BIN_CANDIDATES = ["/usr/bin/gh", "/bin/gh"] as const;

function resolveGhBinary(): string {
  for (const candidate of GH_BIN_CANDIDATES) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  console.error(
    "::error::gh CLI not found at /usr/bin/gh or /bin/gh; install GitHub CLI on the runner.",
  );
  process.exit(1);
}

function writeOutput(name: string, value: string): void {
  const outputPath = (process.env.GITHUB_OUTPUT ?? "").trim();
  if (outputPath.length === 0) {
    return;
  }
  const escaped = value.replaceAll("\n", "%0A");
  appendFileSync(outputPath, `${name}=${escaped}\n`, "utf8");
}

export function fieldsFromPullRequest(
  pr: GithubPullRequestLike,
): PullRequestEventFields | null {
  const number = pr.number;
  const authorLogin = (pr.user?.login ?? "").trim();
  const headRef = (pr.head?.ref ?? "").trim();
  const headSha = (pr.head?.sha ?? "").trim();
  if (number === undefined || !Number.isInteger(number) || number <= 0) {
    return null;
  }
  if (authorLogin.length === 0 || headRef.length === 0 || headSha.length === 0) {
    return null;
  }
  return {
    number,
    authorLogin,
    headRef,
    headSha,
    draft: pr.draft === true,
    body: pr.body ?? "",
  };
}

export function workflowRunEligible(
  workflowRun: GithubEventPayload["workflow_run"],
  workflowName: string,
): boolean {
  if (workflowRun === undefined) {
    return false;
  }
  const conclusion = (workflowRun.conclusion ?? "").trim().toLowerCase();
  if (conclusion !== "success") {
    return false;
  }
  if ((workflowRun.event ?? "").trim() !== "pull_request") {
    return false;
  }
  return (workflowRun.name ?? "").trim() === workflowName.trim();
}

export function pullRequestNumbersFromPayload(
  eventName: string,
  payload: GithubEventPayload,
  workflowName: string,
): number[] {
  const normalized = eventName.trim();
  const numbers = new Set<number>();
  if (normalized === "workflow_run") {
    if (!workflowRunEligible(payload.workflow_run, workflowName)) {
      return [];
    }
    for (const pr of payload.workflow_run?.pull_requests ?? []) {
      const n = pr.number;
      if (n !== undefined && Number.isInteger(n) && n > 0) {
        numbers.add(n);
      }
    }
    return [...numbers];
  }
  const embedded = payload.pull_request;
  if (embedded?.number !== undefined && embedded.number > 0) {
    numbers.add(embedded.number);
  }
  return [...numbers];
}

export function pullRequestFromEventPayload(
  eventName: string,
  payload: GithubEventPayload,
): GithubPullRequestLike | undefined {
  const normalized = eventName.trim();
  if (normalized === "pull_request" || normalized === "pull_request_review") {
    return payload.pull_request;
  }
  return undefined;
}

export function parsePullRequestApiResponse(
  body: GithubPullRequestLike,
): PullRequestEventFields | null {
  return fieldsFromPullRequest(body);
}

export type FetchPullRequestFn = (
  repository: string,
  token: string,
  prNumber: number,
) => PullRequestEventFields | null;

export function fetchPullRequestFieldsViaGh(
  repository: string,
  token: string,
  prNumber: number,
): PullRequestEventFields | null {
  const result = spawnSync(
    resolveGhBinary(),
    ["api", `repos/${repository}/pulls/${prNumber}`],
    {
      encoding: "utf8",
      env: { ...process.env, GH_TOKEN: token, GH_REPO: repository, GITHUB_REPOSITORY: repository },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (result.status !== 0) {
    return null;
  }
  try {
    const parsed = JSON.parse(result.stdout ?? "") as GithubPullRequestLike;
    return parsePullRequestApiResponse(parsed);
  } catch {
    return null;
  }
}

export function resolvePullRequestFields(
  eventName: string,
  payload: GithubEventPayload,
  workflowName: string,
  fetchPullRequest: FetchPullRequestFn,
  repository: string,
  token: string,
): PullRequestEventFields | null {
  const embedded = pullRequestFromEventPayload(eventName, payload);
  if (embedded !== undefined) {
    const direct = fieldsFromPullRequest(embedded);
    if (direct !== null) {
      return direct;
    }
  }

  const numbers = pullRequestNumbersFromPayload(eventName, payload, workflowName);
  for (const prNumber of numbers) {
    const fetched = fetchPullRequest(repository, token, prNumber);
    if (fetched !== null && !fetched.draft) {
      return fetched;
    }
  }
  return null;
}

export function emitPullRequestContextFromEnv(
  env: NodeJS.ProcessEnv,
  fetchPullRequest: FetchPullRequestFn = fetchPullRequestFieldsViaGh,
): void {
  const eventName = (env.GITHUB_EVENT_NAME ?? "").trim();
  const eventPath = (env.GITHUB_EVENT_PATH ?? "").trim();
  const workflowName = (env.CI_WORKFLOW_NAME ?? "CI").trim();
  const repository = (env.GITHUB_REPOSITORY ?? "").trim();
  const token = (env.GITHUB_TOKEN ?? "").trim();

  if (eventPath.length === 0) {
    console.error("::error::GITHUB_EVENT_PATH is required.");
    process.exit(1);
  }

  let payload: GithubEventPayload;
  try {
    payload = JSON.parse(readFileSync(eventPath, "utf8")) as GithubEventPayload;
  } catch {
    console.error("::error::Failed to parse GITHUB_EVENT_PATH as JSON.");
    process.exit(1);
  }

  if (eventName === "workflow_run" && token.length === 0) {
    console.error("::error::GITHUB_TOKEN is required for workflow_run pull request resolution.");
    process.exit(1);
  }

  const fields = resolvePullRequestFields(
    eventName,
    payload,
    workflowName,
    fetchPullRequest,
    repository,
    token,
  );
  if (fields === null) {
    writeOutput("proceed", "false");
    console.log(`Skipping auto-merge: no pull request context for event ${JSON.stringify(eventName)}.`);
    return;
  }
  if (fields.draft) {
    writeOutput("proceed", "false");
    console.log("Skipping auto-merge: pull request is a draft.");
    return;
  }

  writeOutput("proceed", "true");
  writeOutput("pull_request_number", String(fields.number));
  writeOutput("author_login", fields.authorLogin);
  writeOutput("head_ref", fields.headRef);
  writeOutput("head_sha", fields.headSha);
  writeOutput("pr_body", fields.body);
  console.log(
    `Resolved pull request #${fields.number} (${fields.authorLogin}, head ${fields.headRef}) for auto-merge.`,
  );
}

function main(): void {
  emitPullRequestContextFromEnv(process.env);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}