#!/usr/bin/env node
/**
 * Resolve pull request fields for auto-merge across pull_request, pull_request_review,
 * repository_dispatch, and workflow_call callers that forward pull_request events).
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isRecord, parseJsonRecord } from "./json-guards.ts";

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
  client_payload?: {
    pull_request_number?: number | string;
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
  throw new Error("gh CLI not found");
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

function pullRequestNumberFromClientPayload(
  payload: GithubEventPayload,
): number | null {
  const raw = payload.client_payload?.pull_request_number;
  if (raw === undefined || raw === null) {
    return null;
  }
  let n: number;
  if (typeof raw === "number") {
    n = raw;
  } else if (typeof raw === "string") {
    n = Number(raw.trim());
  } else {
    return null;
  }
  if (!Number.isInteger(n) || n <= 0) {
    return null;
  }
  return n;
}

export function pullRequestNumbersFromPayload(
  eventName: string,
  payload: GithubEventPayload,
): number[] {
  const normalized = eventName.trim();
  const numbers = new Set<number>();
  if (normalized === "repository_dispatch") {
    const n = pullRequestNumberFromClientPayload(payload);
    if (n !== null) {
      numbers.add(n);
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
    const root = parseJsonRecord(result.stdout ?? "");
    const parsed = parseGithubPullRequestLike(root);
    if (parsed === null) {
      return null;
    }
    return parsePullRequestApiResponse(parsed);
  } catch {
    return null;
  }
}

function parseGithubUserLike(value: unknown): GithubUserLike | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const login = value.login;
  if (login !== undefined && typeof login !== "string") {
    return undefined;
  }
  const user: GithubUserLike = {};
  if (login !== undefined) {
    user.login = login;
  }
  return user;
}

function parseGithubPullRequestHead(value: unknown): GithubPullRequestLike["head"] | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!isRecord(value)) {
    return null;
  }
  const ref = value.ref;
  const sha = value.sha;
  if (ref !== undefined && typeof ref !== "string") {
    return null;
  }
  if (sha !== undefined && typeof sha !== "string") {
    return null;
  }
  const head: NonNullable<GithubPullRequestLike["head"]> = {};
  if (ref !== undefined) {
    head.ref = ref;
  }
  if (sha !== undefined) {
    head.sha = sha;
  }
  return head;
}

function githubPullRequestScalars(
  value: Record<string, unknown>,
): { number?: number; draft?: boolean; body?: string } | null {
  const number = value.number;
  if (number !== undefined && (typeof number !== "number" || !Number.isInteger(number))) {
    return null;
  }
  const draft = value.draft;
  if (draft !== undefined && typeof draft !== "boolean") {
    return null;
  }
  const body = value.body;
  if (body !== undefined && body !== null && typeof body !== "string") {
    return null;
  }
  const scalars: { number?: number; draft?: boolean; body?: string } = {};
  if (number !== undefined) {
    scalars.number = number;
  }
  if (draft !== undefined) {
    scalars.draft = draft;
  }
  if (typeof body === "string") {
    scalars.body = body;
  }
  return scalars;
}

function parseGithubPullRequestLike(value: unknown): GithubPullRequestLike | null {
  if (!isRecord(value)) {
    return null;
  }
  const scalars = githubPullRequestScalars(value);
  if (scalars === null) {
    return null;
  }
  const user = parseGithubUserLike(value.user);
  const head = parseGithubPullRequestHead(value.head);
  if (head === null) {
    return null;
  }
  const pr: GithubPullRequestLike = {};
  if (scalars.number !== undefined) {
    pr.number = scalars.number;
  }
  if (scalars.draft !== undefined) {
    pr.draft = scalars.draft;
  }
  if (scalars.body !== undefined) {
    pr.body = scalars.body;
  }
  if (user !== undefined) {
    pr.user = user;
  }
  if (head !== undefined) {
    pr.head = head;
  }
  return pr;
}

function parseGithubEventPayload(value: unknown): GithubEventPayload | null {
  if (!isRecord(value)) {
    return null;
  }
  const pullRequest = value.pull_request;
  let embedded: GithubPullRequestLike | undefined;
  if (pullRequest !== undefined) {
    const parsed = parseGithubPullRequestLike(pullRequest);
    if (parsed === null) {
      return null;
    }
    embedded = parsed;
  }
  const payload: GithubEventPayload = {};
  if (embedded !== undefined) {
    payload.pull_request = embedded;
  }
  if (value.client_payload !== undefined) {
    if (!isRecord(value.client_payload)) {
      return null;
    }
    const pullRequestNumber = value.client_payload.pull_request_number;
    if (
      pullRequestNumber !== undefined &&
      typeof pullRequestNumber !== "number" &&
      typeof pullRequestNumber !== "string"
    ) {
      return null;
    }
    const clientPayload: NonNullable<GithubEventPayload["client_payload"]> = {};
    if (pullRequestNumber !== undefined) {
      clientPayload.pull_request_number = pullRequestNumber;
    }
    payload.client_payload = clientPayload;
  }
  return payload;
}

export function resolvePullRequestFields(
  eventName: string,
  payload: GithubEventPayload,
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

  const numbers = pullRequestNumbersFromPayload(eventName, payload);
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
  const repository = (env.GITHUB_REPOSITORY ?? "").trim();
  const token = (env.GITHUB_TOKEN ?? "").trim();

  if (eventPath.length === 0) {
    console.error("::error::GITHUB_EVENT_PATH is required.");
    process.exit(1);
  }

  let payload: GithubEventPayload;
  try {
    const parsed: unknown = JSON.parse(readFileSync(eventPath, "utf8"));
    const eventPayload = parseGithubEventPayload(parsed);
    if (eventPayload === null) {
      console.error("::error::GITHUB_EVENT_PATH JSON is not a valid event payload.");
      process.exit(1);
    }
    payload = eventPayload;
  } catch {
    console.error("::error::Failed to parse GITHUB_EVENT_PATH as JSON.");
    process.exit(1);
  }

  if (
    (eventName === "repository_dispatch" || eventName === "workflow_call") &&
    token.length === 0
  ) {
    console.error("::error::GITHUB_TOKEN is required for pull request resolution via API.");
    process.exit(1);
  }

  const fields = resolvePullRequestFields(
    eventName,
    payload,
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