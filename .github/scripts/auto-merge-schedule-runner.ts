#!/usr/bin/env node
/**
 * Process open pull requests for auto-merge on trusted triggers (schedule,
 * workflow_dispatch, workflow_call). Uses the GitHub API only — never PR checkout.
 */
import { fileURLToPath } from "node:url";
import { DEPENDABOT_LOGIN } from "./auto-merge-eligibility.ts";
import {
  assessDependabotPullRequest,
  isPullRequestCommitLike,
  type PullRequestCommitLike,
} from "./dependabot-auto-merge-preflight.ts";
import {
  fieldsFromPullRequest,
  type PullRequestEventFields,
  type GithubPullRequestLike,
} from "./auto-merge-event-context.ts";
import {
  evaluateCiPassedPreflight,
  fetchDefaultBranchStatusContexts,
} from "./auto-merge-repository-preflight.ts";
import {
  gh,
  runAutoMerge,
  type AutoMergeEnv,
} from "./auto-merge.ts";
import { isRecord } from "./json-guards.ts";

function parseBool(value: string | undefined, name: string): boolean {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "true") {
    return true;
  }
  if (v === "false") {
    return false;
  }
  console.error(`::error::${name} must be true or false (got ${JSON.stringify(value)})`);
  process.exit(1);
  throw new Error(`${name} must be true or false`);
}

function pullRequestBodyFromApi(body: unknown): string | null {
  if (body === null || body === undefined) {
    return "";
  }
  if (typeof body === "string") {
    return body;
  }
  return null;
}

function loginFromApiUser(user: unknown): string {
  if (isRecord(user) && typeof user.login === "string") {
    return user.login;
  }
  return "";
}

function headFromApiHead(head: unknown): { ref: string; sha: string } | null {
  if (!isRecord(head)) {
    return null;
  }
  const headRef = typeof head.ref === "string" ? head.ref : "";
  const headSha = typeof head.sha === "string" ? head.sha : "";
  if (headRef.length === 0 || headSha.length === 0) {
    return null;
  }
  return { ref: headRef, sha: headSha };
}

function parseGithubPullRequestStub(value: unknown): GithubPullRequestLike | null {
  if (!isRecord(value)) {
    return null;
  }
  const number = value.number;
  if (typeof number !== "number" || !Number.isInteger(number) || number <= 0) {
    return null;
  }
  const login = loginFromApiUser(value.user);
  const head = headFromApiHead(value.head);
  const prBody = pullRequestBodyFromApi(value.body);
  if (prBody === null || login.length === 0 || head === null) {
    return null;
  }
  return {
    number,
    draft: value.draft === true,
    body: prBody,
    user: { login },
    head,
  };
}

function parseOpenPullRequests(stdout: string): PullRequestEventFields[] {
  const parsed: unknown = JSON.parse(stdout);
  if (!Array.isArray(parsed)) {
    throw new TypeError("expected array");
  }
  const fields: PullRequestEventFields[] = [];
  for (const entry of parsed) {
    const stub = parseGithubPullRequestStub(entry);
    if (stub === null) {
      continue;
    }
    const prFields = fieldsFromPullRequest(stub);
    if (prFields !== null && !prFields.draft) {
      fields.push(prFields);
    }
  }
  return fields;
}

export function listOpenPullRequests(
  repository: string,
  token: string,
): PullRequestEventFields[] {
  const result = gh(
    ["api", `repos/${repository}/pulls`, "--paginate", "-f", "state=open", "-f", "per_page=100"],
    token,
    repository,
  );
  if (!result.ok) {
    console.error(`::error::Failed to list open pull requests: ${result.stderr.trim()}`);
    process.exit(1);
    throw new Error("Failed to list open pull requests");
  }
  try {
    return parseOpenPullRequests(result.stdout);
  } catch {
    console.error("::error::Failed to parse open pull requests JSON from gh api.");
    process.exit(1);
    throw new Error("Failed to parse open pull requests JSON");
  }
}

function parsePullRequestCommits(stdout: string): PullRequestCommitLike[] {
  const parsed: unknown = JSON.parse(stdout);
  if (!Array.isArray(parsed)) {
    throw new TypeError("expected array");
  }
  const commits: PullRequestCommitLike[] = [];
  for (const entry of parsed) {
    if (isPullRequestCommitLike(entry)) {
      commits.push(entry);
    }
  }
  return commits;
}

function loadDependabotCommits(
  repository: string,
  prNumber: number,
  token: string,
): PullRequestCommitLike[] {
  const result = gh(
    ["api", `repos/${repository}/pulls/${prNumber}/commits`, "--paginate"],
    token,
    repository,
  );
  if (!result.ok) {
    console.error(
      `::error::Failed to list commits for pull request #${prNumber}: ${result.stderr.trim()}`,
    );
    process.exit(1);
    throw new Error("Failed to list pull request commits");
  }
  try {
    return parsePullRequestCommits(result.stdout);
  } catch {
    console.error("::error::Failed to parse pull request commits JSON.");
    process.exit(1);
    throw new Error("Failed to parse pull request commits JSON");
  }
}

function dependabotMetadata(
  repository: string,
  prNumber: number,
  checksToken: string,
): { updateType: string; dependencyGroup: string } {
  const commits = loadDependabotCommits(repository, prNumber, checksToken);
  const decision = assessDependabotPullRequest(commits);
  if (!decision.proceed) {
    console.log(
      `Skipping auto-merge for #${prNumber}: Dependabot preflight — ${decision.reason}`,
    );
    return { updateType: "", dependencyGroup: "" };
  }
  return {
    updateType: decision.updateType,
    dependencyGroup: decision.dependencyGroup,
  };
}

export function autoMergeEnvForPullRequest(
  core: Omit<AutoMergeEnv, "token" | "checksReadToken">,
  appToken: string,
  checksReadToken: string,
): AutoMergeEnv {
  return {
    ...core,
    token: appToken,
    checksReadToken,
  };
}

export function runAutoMergeSchedule(deps: {
  listOpen: (repository: string, token: string) => PullRequestEventFields[];
  ciPassedRequired: (contexts: string[]) => boolean;
  contextsForRepo: (token: string, repository: string) => string[];
}): void {
  const appToken = (process.env.GITHUB_APP_TOKEN ?? "").trim();
  const checksToken = (process.env.GITHUB_CHECKS_READ_TOKEN ?? process.env.GITHUB_TOKEN ?? "").trim();
  const repository = (process.env.GITHUB_REPOSITORY ?? "").trim();
  if (appToken.length === 0) {
    console.error("::error::GITHUB_APP_TOKEN is required.");
    process.exit(1);
  }
  if (checksToken.length === 0) {
    console.error("::error::GITHUB_CHECKS_READ_TOKEN or GITHUB_TOKEN is required.");
    process.exit(1);
  }
  if (!repository.includes("/")) {
    console.error("::error::GITHUB_REPOSITORY must be owner/name.");
    process.exit(1);
  }

  const contexts = deps.contextsForRepo(checksToken, repository);
  const preflight = deps.ciPassedRequired(contexts);
  if (!preflight) {
    console.log(
      "Skipping auto-merge: default branch does not require the ci-passed status check.",
    );
    return;
  }

  const mergeMethod = (process.env.MERGE_METHOD ?? "squash").trim().toLowerCase();
  if (!new Set(["squash", "merge", "rebase"]).has(mergeMethod)) {
    console.error(
      `::error::MERGE_METHOD must be squash, merge, or rebase (got ${JSON.stringify(mergeMethod)}).`,
    );
    process.exit(1);
  }

  const allowDependabot = parseBool(process.env.ALLOW_DEPENDABOT, "ALLOW_DEPENDABOT");
  const allowReleasePrs = parseBool(process.env.ALLOW_RELEASE_PRS, "ALLOW_RELEASE_PRS");
  const allowHumanPrs = parseBool(process.env.ALLOW_HUMAN_PRS, "ALLOW_HUMAN_PRS");

  const pullRequests = deps.listOpen(repository, checksToken);
  if (pullRequests.length === 0) {
    console.log("No open non-draft pull requests to evaluate for auto-merge.");
    return;
  }

  console.log(`Evaluating ${pullRequests.length} open pull request(s) for auto-merge.`);

  for (const pr of pullRequests) {
    console.log(`--- pull request #${pr.number} (${pr.authorLogin}) ---`);
    let dependabotUpdateType = "";
    let dependabotDependencyGroup = "";
    if (
      allowDependabot &&
      pr.authorLogin.toLowerCase() === DEPENDABOT_LOGIN.toLowerCase()
    ) {
      const meta = dependabotMetadata(repository, pr.number, checksToken);
      dependabotUpdateType = meta.updateType;
      dependabotDependencyGroup = meta.dependencyGroup;
    }

    const cfg = autoMergeEnvForPullRequest(
      {
        allowDependabot,
        allowReleasePrs,
        allowHumanPrs,
        authorLogin: pr.authorLogin,
        headRef: pr.headRef,
        headSha: pr.headSha,
        mergeMethod,
        prNumber: pr.number,
        repository,
        dependabotUpdateType,
        dependabotDependencyGroup,
        prBody: pr.body,
      },
      appToken,
      checksToken,
    );
    runAutoMerge(cfg);
  }
}

function main(): void {
  runAutoMergeSchedule({
    listOpen: listOpenPullRequests,
    ciPassedRequired: (contexts) => evaluateCiPassedPreflight(contexts).proceed,
    contextsForRepo: fetchDefaultBranchStatusContexts,
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}