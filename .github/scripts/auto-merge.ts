#!/usr/bin/env node
/**
 * Approve and enable auto-merge for low-risk pull requests (Dependabot patch/minor,
 * Release Please release PRs, and trusted-human PRs after org review + ci-passed).
 * Ineligible PRs exit 0 with a log line (fail closed).
 */

import { appendFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  QUALIFYING_APPROVER_LOGINS,
  RELEASE_BOT_LOGIN,
  evaluateDependabotUpdateEligibility,
  isDependabotAuthor,
  isReleaseBotAuthor,
  isTrustedHumanAuthor,
  releaseHeadRefEligible,
  releasePrFilesEligible,
  type PullRequestFileLike,
} from "./auto-merge-eligibility.ts";
import {
  CI_PASSED_CONTEXT,
  isCiPassedContext,
} from "./auto-merge-repository-preflight.ts";
import {
  RELEASE_MAJOR_HOLD_LABEL,
  evaluateReleaseVersionGate,
} from "./release-please-version-gate.ts";
import {
  flattenCheckRunsFromSlurpPages,
  parseGhApiCheckRunSlurpPages,
  type GhApiCheckRunLike,
} from "./gh-api-paginate.ts";
import { isRecord, parseJsonRecord } from "./json-guards.ts";

export interface AutoMergeEnv {
  allowDependabot: boolean;
  allowReleasePrs: boolean;
  allowHumanPrs: boolean;
  authorLogin: string;
  headRef: string;
  headSha: string;
  mergeMethod: string;
  prNumber: number;
  repository: string;
  dependabotUpdateType: string;
  dependabotDependencyGroup: string;
  dependabotUpdatedDependenciesJson: string;
  prBody: string;
  token: string;
  /** GITHUB_TOKEN (or equivalent) for read-only checks:read API calls. */
  checksReadToken: string;
  /**
   * When true (scheduled multi-PR sweeps), log GitHub API failures and skip the current PR
   * instead of exiting the whole job.
   */
  continueOnGhError?: boolean;
}

function handleGhError(cfg: AutoMergeEnv, summary: string): "continue" | "fatal" {
  if (cfg.continueOnGhError === true) {
    console.log(`Skipping auto-merge for #${cfg.prNumber}: ${summary}`);
    return "continue";
  }
  console.error(`::error::${summary}`);
  process.exit(1);
  throw new Error(summary);
}

const MERGE_METHODS = new Set(["squash", "merge", "rebase"]);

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

let ghBinaryCache: string | null = null;

function ghBinary(): string {
  ghBinaryCache ??= resolveGhBinary();
  return ghBinaryCache;
}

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

function parseEnvCore(
  env: NodeJS.ProcessEnv,
): Omit<AutoMergeEnv, "token" | "checksReadToken"> {
  const prNumber = Number(env.PULL_REQUEST_NUMBER ?? "");
  if (!Number.isInteger(prNumber) || prNumber <= 0) {
    console.error("::error::PULL_REQUEST_NUMBER must be a positive integer.");
    process.exit(1);
  }

  const repository = (env.GITHUB_REPOSITORY ?? "").trim();
  if (!repository.includes("/")) {
    console.error("::error::GITHUB_REPOSITORY must be owner/name.");
    process.exit(1);
  }

  const mergeMethod = (env.MERGE_METHOD ?? "squash").trim().toLowerCase();
  if (!MERGE_METHODS.has(mergeMethod)) {
    console.error(
      `::error::MERGE_METHOD must be squash, merge, or rebase (got ${JSON.stringify(mergeMethod)}).`,
    );
    process.exit(1);
  }

  const headSha = (env.PR_HEAD_SHA ?? "").trim();

  return {
    allowDependabot: parseBool(env.ALLOW_DEPENDABOT, "ALLOW_DEPENDABOT"),
    allowReleasePrs: parseBool(env.ALLOW_RELEASE_PRS, "ALLOW_RELEASE_PRS"),
    allowHumanPrs: parseBool(env.ALLOW_HUMAN_PRS, "ALLOW_HUMAN_PRS"),
    authorLogin: (env.PR_AUTHOR_LOGIN ?? "").trim(),
    headRef: (env.PR_HEAD_REF ?? "").trim(),
    headSha,
    mergeMethod,
    prNumber,
    repository,
    dependabotUpdateType: (env.DEPENDABOT_UPDATE_TYPE ?? "").trim(),
    dependabotDependencyGroup: (env.DEPENDABOT_DEPENDENCY_GROUP ?? "").trim(),
    dependabotUpdatedDependenciesJson: env.DEPENDABOT_UPDATED_DEPENDENCIES_JSON ?? "",
    prBody: env.PR_BODY ?? "",
  };
}

export function parseEnv(env: NodeJS.ProcessEnv): AutoMergeEnv {
  const token = (env.GITHUB_APP_TOKEN ?? "").trim();
  if (token.length === 0) {
    console.error("::error::GITHUB_APP_TOKEN is required.");
    process.exit(1);
  }
  const checksReadToken = (env.GITHUB_CHECKS_READ_TOKEN ?? env.GITHUB_TOKEN ?? "").trim();
  if (checksReadToken.length === 0) {
    console.error("::error::GITHUB_CHECKS_READ_TOKEN or GITHUB_TOKEN is required.");
    process.exit(1);
  }
  return { ...parseEnvCore(env), token, checksReadToken };
}

export function emitAutoMergeEligibility(env: NodeJS.ProcessEnv): void {
  const decision = evaluateEligibility({
    ...parseEnvCore(env),
    token: "unused",
    checksReadToken: "unused",
  });
  const outputPath = (env.GITHUB_OUTPUT ?? "").trim();
  const eligible = decision.eligible ? "true" : "false";
  if (outputPath.length > 0) {
    appendFileSync(outputPath, `eligible=${eligible}\n`, "utf8");
    if (decision.eligible) {
      appendFileSync(outputPath, `kind=${decision.kind}\n`, "utf8");
    }
  }
  if (!decision.eligible) {
    console.log(`Skipping auto-merge: ${decision.reason}`);
  }
}

export type EligibilityReason =
  | { eligible: true; kind: "dependabot" | "release" | "human" }
  | { eligible: false; reason: string };

export function evaluateEligibility(cfg: AutoMergeEnv): EligibilityReason {
  if (cfg.allowDependabot && isDependabotAuthor(cfg.authorLogin)) {
    const dependabotDecision = evaluateDependabotUpdateEligibility(
      cfg.dependabotUpdateType,
      cfg.dependabotDependencyGroup,
      cfg.dependabotUpdatedDependenciesJson,
    );
    if (!dependabotDecision.eligible) {
      return {
        eligible: false,
        reason: dependabotDecision.reason,
      };
    }
    return { eligible: true, kind: "dependabot" };
  }

  if (cfg.allowReleasePrs && isReleaseBotAuthor(cfg.authorLogin)) {
    if (!releaseHeadRefEligible(cfg.headRef)) {
      return {
        eligible: false,
        reason: `Release bot PR head ref ${JSON.stringify(cfg.headRef)} does not start with release-please--.`,
      };
    }
    return { eligible: true, kind: "release" };
  }

  if (cfg.allowHumanPrs && isTrustedHumanAuthor(cfg.authorLogin)) {
    return { eligible: true, kind: "human" };
  }

  return {
    eligible: false,
    reason: `Pull request author ${JSON.stringify(cfg.authorLogin)} is not an auto-merge candidate.`,
  };
}

export function ghEnv(token: string, repository: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GH_TOKEN: token,
    GITHUB_REPOSITORY: repository,
    GH_REPO: repository,
  };
}

export type GhResult = { ok: boolean; stdout: string; stderr: string; status: number };

export type GhInvoker = (args: string[], token: string, repository: string) => GhResult;

let ghInvokerForTests: GhInvoker | undefined;

/** Replaces `gh()` with a test double until cleared with `undefined`. */
export function setGhInvokerForTests(invoker: GhInvoker | undefined): void {
  ghInvokerForTests = invoker;
}

function ghSpawn(
  args: string[],
  token: string,
  repository: string,
): GhResult {
  const result = spawnSync(ghBinary(), args, {
    encoding: "utf8",
    env: ghEnv(token, repository),
    stdio: ["ignore", "pipe", "pipe"],
  });
  return {
    ok: result.status === 0,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    status: result.status ?? 1,
  };
}

export function gh(
  args: string[],
  token: string,
  repository: string,
): GhResult {
  if (ghInvokerForTests !== undefined) {
    return ghInvokerForTests(args, token, repository);
  }
  return ghSpawn(args, token, repository);
}

function isPullRequestFileLike(value: unknown): value is PullRequestFileLike {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.filename === "string";
}

function parsePullRequestFiles(stdout: string): PullRequestFileLike[] {
  const parsed: unknown = JSON.parse(stdout);
  if (!Array.isArray(parsed)) {
    throw new TypeError("expected array");
  }
  const files: PullRequestFileLike[] = [];
  for (const entry of parsed) {
    if (isPullRequestFileLike(entry)) {
      files.push(entry);
    }
  }
  return files;
}

export function fetchPullRequestFiles(cfg: AutoMergeEnv): PullRequestFileLike[] {
  const result = gh(
    ["api", `repos/${cfg.repository}/pulls/${cfg.prNumber}/files`, "--paginate"],
    cfg.token,
    cfg.repository,
  );
  if (!result.ok) {
    if (handleGhError(cfg, `Failed to list pull request files: ${result.stderr.trim()}`) === "continue") {
      return [];
    }
    return [];
  }
  try {
    return parsePullRequestFiles(result.stdout);
  } catch {
    if (handleGhError(cfg, "Failed to parse pull request files JSON from gh api.") === "continue") {
      return [];
    }
    return [];
  }
}

interface PullRequestReviewLike {
  state?: string;
  user?: { login?: string };
}

function isPullRequestReviewLike(value: unknown): value is PullRequestReviewLike {
  if (!isRecord(value)) {
    return false;
  }
  if (value.state !== undefined && typeof value.state !== "string") {
    return false;
  }
  const user = value.user;
  if (user !== undefined) {
    if (!isRecord(user)) {
      return false;
    }
    if (user.login !== undefined && typeof user.login !== "string") {
      return false;
    }
  }
  return true;
}

function parsePullRequestReviews(stdout: string): PullRequestReviewLike[] {
  const parsed: unknown = JSON.parse(stdout);
  if (!Array.isArray(parsed)) {
    throw new TypeError("expected array");
  }
  const reviews: PullRequestReviewLike[] = [];
  for (const entry of parsed) {
    if (isPullRequestReviewLike(entry)) {
      reviews.push(entry);
    }
  }
  return reviews;
}

export function listPullRequestReviews(cfg: AutoMergeEnv): PullRequestReviewLike[] {
  const result = gh(
    ["api", `repos/${cfg.repository}/pulls/${cfg.prNumber}/reviews`, "--paginate"],
    cfg.token,
    cfg.repository,
  );
  if (!result.ok) {
    if (handleGhError(cfg, `Failed to list pull request reviews: ${result.stderr.trim()}`) === "continue") {
      return [];
    }
    return [];
  }
  try {
    return parsePullRequestReviews(result.stdout);
  } catch {
    if (handleGhError(cfg, "Failed to parse pull request reviews JSON from gh api.") === "continue") {
      return [];
    }
    return [];
  }
}

export function latestReviewStateByLogin(
  reviews: PullRequestReviewLike[],
): Map<string, string> {
  const latest = new Map<string, string>();
  for (const review of reviews) {
    const login = (review.user?.login ?? "").trim().toLowerCase();
    if (login.length === 0) {
      continue;
    }
    const state = (review.state ?? "").trim();
    if (state.length > 0) {
      latest.set(login, state);
    }
  }
  return latest;
}

export function hasQualifyingApproval(reviews: PullRequestReviewLike[]): boolean {
  const latest = latestReviewStateByLogin(reviews);
  for (const login of QUALIFYING_APPROVER_LOGINS) {
    if (latest.get(login.toLowerCase()) === "APPROVED") {
      return true;
    }
  }
  return false;
}

export function reviewerAlreadyApproved(
  cfg: AutoMergeEnv,
  botLogin: string = RELEASE_BOT_LOGIN,
): boolean {
  const reviews = listPullRequestReviews(cfg);
  return reviews.some(
    (review) =>
      review.state === "APPROVED" &&
      (review.user?.login ?? "").toLowerCase() === botLogin.toLowerCase(),
  );
}

export function ciPassedSuccessfulOnHead(checkRuns: GhApiCheckRunLike[]): boolean {
  for (const run of checkRuns) {
    const name = (run.name ?? "").trim();
    if (!isCiPassedContext(name)) {
      continue;
    }
    const status = (run.status ?? "").trim().toLowerCase();
    const conclusion = (run.conclusion ?? "").trim().toLowerCase();
    if (status === "completed" && conclusion === "success") {
      return true;
    }
  }
  return false;
}

export function fetchCiPassedStateOnHead(cfg: AutoMergeEnv): boolean {
  if (cfg.headSha.trim().length === 0) {
    if (handleGhError(cfg, "PR_HEAD_SHA is required to verify ci-passed on the pull request head.") === "continue") {
      return false;
    }
    return false;
  }
  const result = gh(
    [
      "api",
      `repos/${cfg.repository}/commits/${cfg.headSha}/check-runs`,
      "--paginate",
      "--slurp",
    ],
    cfg.checksReadToken,
    cfg.repository,
  );
  if (!result.ok) {
    if (handleGhError(cfg, `Failed to list check runs for head commit: ${result.stderr.trim()}`) === "continue") {
      return false;
    }
    return false;
  }
  let pages: ReturnType<typeof parseGhApiCheckRunSlurpPages>;
  try {
    pages = parseGhApiCheckRunSlurpPages(result.stdout);
  } catch {
    if (handleGhError(cfg, "Failed to parse check runs JSON from gh api.") === "continue") {
      return false;
    }
    return false;
  }
  const runs = flattenCheckRunsFromSlurpPages(pages);
  return ciPassedSuccessfulOnHead(runs);
}

function approvePullRequest(cfg: AutoMergeEnv): boolean {
  const result = gh(
    ["pr", "review", String(cfg.prNumber), "--approve", "--body", "Auto-approved for low-risk merge."],
    cfg.token,
    cfg.repository,
  );
  if (!result.ok) {
    handleGhError(cfg, `Failed to approve pull request: ${result.stderr.trim()}`);
    return false;
  }
  console.log(`Approved pull request #${cfg.prNumber}.`);
  return true;
}

function pullRequestHasLabel(cfg: AutoMergeEnv, label: string): boolean {
  const result = gh(
    [
      "api",
      `repos/${cfg.repository}/issues/${cfg.prNumber}/labels`,
      "--paginate",
      "-q",
      ".[].name",
    ],
    cfg.token,
    cfg.repository,
  );
  if (!result.ok) {
    if (handleGhError(cfg, `Failed to list pull request labels: ${result.stderr.trim()}`) === "continue") {
      return false;
    }
    return false;
  }
  const names = result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return names.includes(label);
}

function ensureMajorHoldLabel(cfg: AutoMergeEnv, reason: string): void {
  if (pullRequestHasLabel(cfg, RELEASE_MAJOR_HOLD_LABEL)) {
    console.log(`Pull request already has label ${RELEASE_MAJOR_HOLD_LABEL}.`);
    return;
  }
  const result = gh(
    [
      "api",
      "--method",
      "POST",
      `repos/${cfg.repository}/issues/${cfg.prNumber}/labels`,
      "-f",
      `labels[]=${RELEASE_MAJOR_HOLD_LABEL}`,
    ],
    cfg.token,
    cfg.repository,
  );
  if (!result.ok) {
    const comment = gh(
      [
        "pr",
        "comment",
        String(cfg.prNumber),
        "--body",
        `Auto-merge withheld (${RELEASE_MAJOR_HOLD_LABEL}): ${reason}`,
      ],
      cfg.token,
      cfg.repository,
    );
    if (!comment.ok) {
      if (handleGhError(cfg, `Failed to apply ${RELEASE_MAJOR_HOLD_LABEL} or comment: ${result.stderr.trim()}`) === "continue") {
        return;
      }
      return;
    }
    console.log(`Posted major-hold comment on pull request #${cfg.prNumber}.`);
    return;
  }
  console.log(`Applied label ${RELEASE_MAJOR_HOLD_LABEL} to pull request #${cfg.prNumber}.`);
}

function pullRequestAutoMergeEnabled(cfg: AutoMergeEnv): boolean {
  const result = gh(
    ["pr", "view", String(cfg.prNumber), "--json", "autoMergeRequest"],
    cfg.token,
    cfg.repository,
  );
  if (!result.ok) {
    if (handleGhError(cfg, `Failed to read pull request auto-merge state: ${result.stderr.trim()}`) === "continue") {
      return false;
    }
    return false;
  }
  try {
    const body = parseJsonRecord(result.stdout);
    return body.autoMergeRequest !== null && body.autoMergeRequest !== undefined;
  } catch {
    if (handleGhError(cfg, "Failed to parse pull request auto-merge JSON from gh.") === "continue") {
      return false;
    }
    return false;
  }
}

function enableAutoMerge(cfg: AutoMergeEnv): boolean {
  const args = ["pr", "merge", String(cfg.prNumber), "--auto", `--${cfg.mergeMethod}`];
  const result = gh(args, cfg.token, cfg.repository);
  if (!result.ok) {
    handleGhError(cfg, `Failed to enable auto-merge: ${result.stderr.trim()}`);
    return false;
  }
  console.log(`Enabled auto-merge for pull request #${cfg.prNumber} (${cfg.mergeMethod}).`);
  return true;
}

function disableAutoMerge(cfg: AutoMergeEnv): void {
  if (!pullRequestAutoMergeEnabled(cfg)) {
    console.log("Pull request does not have auto-merge enabled; nothing to disable.");
    return;
  }
  const result = gh(
    ["pr", "merge", String(cfg.prNumber), "--disable-auto"],
    cfg.token,
    cfg.repository,
  );
  if (!result.ok) {
    if (handleGhError(cfg, `Failed to disable auto-merge: ${result.stderr.trim()}`) === "continue") {
      return;
    }
    return;
  }
  console.log(`Disabled auto-merge for pull request #${cfg.prNumber}.`);
}

function releaseMergeBlocked(cfg: AutoMergeEnv): boolean {
  const files = fetchPullRequestFiles(cfg);
  if (!releasePrFilesEligible(files)) {
    console.log("Skipping auto-merge: release PR changed files are outside the allowlist or version-only contract.");
    disableAutoMerge(cfg);
    return true;
  }
  const versionGate = evaluateReleaseVersionGate(files, cfg.prBody);
  if (versionGate.autoMerge) {
    return false;
  }
  const logReason = `Skipping auto-merge: ${versionGate.reason}.`;
  console.log(logReason);
  if ("majorHold" in versionGate && versionGate.majorHold) {
    ensureMajorHoldLabel(cfg, versionGate.reason);
  }
  disableAutoMerge(cfg);
  return true;
}

function qualifyingApproversLabel(): string {
  return [...QUALIFYING_APPROVER_LOGINS].map((login) => JSON.stringify(login)).join(" or ");
}

function syncHumanAutoMerge(cfg: AutoMergeEnv): void {
  const reviews = listPullRequestReviews(cfg);
  if (!hasQualifyingApproval(reviews)) {
    console.log(`Skipping auto-merge: no qualifying approval from ${qualifyingApproversLabel()}.`);
    disableAutoMerge(cfg);
    return;
  }
  if (!fetchCiPassedStateOnHead(cfg)) {
    console.log(
      `Skipping auto-merge: required ${JSON.stringify(CI_PASSED_CONTEXT)} check is not successful on the pull request head.`,
    );
    return;
  }
  enableAutoMerge(cfg);
}

function syncLowRiskBotAutoMerge(cfg: AutoMergeEnv): void {
  if (isReleaseBotAuthor(cfg.authorLogin)) {
    console.log(
      "Release Please pull request authored by the release app; skipping self-approval.",
    );
  } else if (!reviewerAlreadyApproved(cfg)) {
    if (!approvePullRequest(cfg)) {
      return;
    }
  } else {
    console.log("Pull request already approved by the release app; skipping review.");
  }
  enableAutoMerge(cfg);
}

export function runAutoMerge(cfg: AutoMergeEnv): void {
  const decision = evaluateEligibility(cfg);
  if (!decision.eligible) {
    console.log(`Skipping auto-merge: ${decision.reason}`);
    disableAutoMerge(cfg);
    return;
  }

  if (decision.kind === "release" && releaseMergeBlocked(cfg)) {
    return;
  }

  if (decision.kind === "human") {
    syncHumanAutoMerge(cfg);
    return;
  }

  syncLowRiskBotAutoMerge(cfg);
}

function main(): void {
  if (parseBool(process.env.AUTO_MERGE_ELIGIBILITY_ONLY ?? "false", "AUTO_MERGE_ELIGIBILITY_ONLY")) {
    emitAutoMergeEligibility(process.env);
    return;
  }
  const cfg = parseEnv(process.env);
  runAutoMerge(cfg);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}