#!/usr/bin/env node
/**
 * Approve and enable auto-merge for low-risk pull requests (Dependabot patch/minor
 * and Release Please release PRs). Ineligible PRs exit 0 with a log line (fail closed).
 */

import { appendFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  RELEASE_BOT_LOGIN,
  dependabotUpdateEligible,
  isDependabotAuthor,
  isReleaseBotAuthor,
  releaseHeadRefEligible,
  releasePrFilesEligible,
  type PullRequestFileLike,
} from "./auto-merge-eligibility.ts";
import {
  RELEASE_MAJOR_HOLD_LABEL,
  evaluateReleaseVersionGate,
} from "./release-please-version-gate.ts";
import { isRecord, parseJsonRecord } from "./json-guards.ts";

export interface AutoMergeEnv {
  allowDependabot: boolean;
  allowReleasePrs: boolean;
  authorLogin: string;
  headRef: string;
  mergeMethod: string;
  prNumber: number;
  repository: string;
  dependabotUpdateType: string;
  dependabotDependencyGroup: string;
  prBody: string;
  token: string;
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
): Omit<AutoMergeEnv, "token"> {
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

  return {
    allowDependabot: parseBool(env.ALLOW_DEPENDABOT, "ALLOW_DEPENDABOT"),
    allowReleasePrs: parseBool(env.ALLOW_RELEASE_PRS, "ALLOW_RELEASE_PRS"),
    authorLogin: (env.PR_AUTHOR_LOGIN ?? "").trim(),
    headRef: (env.PR_HEAD_REF ?? "").trim(),
    mergeMethod,
    prNumber,
    repository,
    dependabotUpdateType: (env.DEPENDABOT_UPDATE_TYPE ?? "").trim(),
    dependabotDependencyGroup: (env.DEPENDABOT_DEPENDENCY_GROUP ?? "").trim(),
    prBody: env.PR_BODY ?? "",
  };
}

export function parseEnv(env: NodeJS.ProcessEnv): AutoMergeEnv {
  const token = (env.GITHUB_APP_TOKEN ?? "").trim();
  if (token.length === 0) {
    console.error("::error::GITHUB_APP_TOKEN is required.");
    process.exit(1);
  }
  return { ...parseEnvCore(env), token };
}

export function emitAutoMergeEligibility(env: NodeJS.ProcessEnv): void {
  const decision = evaluateEligibility({ ...parseEnvCore(env), token: "unused" });
  const outputPath = (env.GITHUB_OUTPUT ?? "").trim();
  const eligible = decision.eligible ? "true" : "false";
  if (outputPath.length > 0) {
    appendFileSync(outputPath, `eligible=${eligible}\n`, "utf8");
  }
  if (!decision.eligible) {
    console.log(`Skipping auto-merge: ${decision.reason}`);
  }
}

export type EligibilityReason =
  | { eligible: true; kind: "dependabot" | "release" }
  | { eligible: false; reason: string };

export function evaluateEligibility(cfg: AutoMergeEnv): EligibilityReason {
  if (cfg.allowDependabot && isDependabotAuthor(cfg.authorLogin)) {
    if (!dependabotUpdateEligible(cfg.dependabotUpdateType, cfg.dependabotDependencyGroup)) {
      return {
        eligible: false,
        reason: `Dependabot PR update type ${JSON.stringify(cfg.dependabotUpdateType)} is not patch/minor auto-merge eligible.`,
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

export function gh(
  args: string[],
  token: string,
  repository: string,
): { ok: boolean; stdout: string; stderr: string; status: number } {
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
    console.error(`::error::Failed to list pull request files: ${result.stderr.trim()}`);
    process.exit(1);
    throw new Error("Failed to list pull request files");
  }
  try {
    return parsePullRequestFiles(result.stdout);
  } catch {
    console.error("::error::Failed to parse pull request files JSON from gh api.");
    process.exit(1);
    throw new Error("Failed to parse pull request files JSON");
  }
}

function reviewApprovedByBot(entry: unknown, botLogin: string): boolean {
  if (!isRecord(entry)) {
    return false;
  }
  if (entry.state !== "APPROVED") {
    return false;
  }
  const user = entry.user;
  if (!isRecord(user)) {
    return false;
  }
  const login = user.login;
  if (typeof login !== "string") {
    return false;
  }
  return login.toLowerCase() === botLogin.toLowerCase();
}

export function reviewerAlreadyApproved(
  cfg: AutoMergeEnv,
  botLogin: string = RELEASE_BOT_LOGIN,
): boolean {
  const result = gh(
    ["api", `repos/${cfg.repository}/pulls/${cfg.prNumber}/reviews`, "--paginate"],
    cfg.token,
    cfg.repository,
  );
  if (!result.ok) {
    console.error(`::error::Failed to list pull request reviews: ${result.stderr.trim()}`);
    process.exit(1);
    throw new Error("Failed to list pull request reviews");
  }
  try {
    const parsed: unknown = JSON.parse(result.stdout);
    if (!Array.isArray(parsed)) {
      throw new TypeError("expected array");
    }
    return parsed.some((entry) => reviewApprovedByBot(entry, botLogin));
  } catch {
    console.error("::error::Failed to parse pull request reviews JSON from gh api.");
    process.exit(1);
    throw new Error("Failed to parse pull request reviews JSON");
  }
}

function approvePullRequest(cfg: AutoMergeEnv): void {
  const result = gh(
    ["pr", "review", String(cfg.prNumber), "--approve", "--body", "Auto-approved for low-risk merge."],
    cfg.token,
    cfg.repository,
  );
  if (!result.ok) {
    console.error(`::error::Failed to approve pull request: ${result.stderr.trim()}`);
    process.exit(1);
  }
  console.log(`Approved pull request #${cfg.prNumber}.`);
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
    console.error(`::error::Failed to list pull request labels: ${result.stderr.trim()}`);
    process.exit(1);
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
      console.error(`::error::Failed to apply ${RELEASE_MAJOR_HOLD_LABEL} or comment: ${result.stderr.trim()}`);
      process.exit(1);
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
    console.error(`::error::Failed to read pull request auto-merge state: ${result.stderr.trim()}`);
    process.exit(1);
    throw new Error("Failed to read pull request auto-merge state");
  }
  try {
    const body = parseJsonRecord(result.stdout);
    return body.autoMergeRequest !== null && body.autoMergeRequest !== undefined;
  } catch {
    console.error("::error::Failed to parse pull request auto-merge JSON from gh.");
    process.exit(1);
    throw new Error("Failed to parse pull request auto-merge JSON");
  }
}

function enableAutoMerge(cfg: AutoMergeEnv): void {
  const args = ["pr", "merge", String(cfg.prNumber), "--auto", `--${cfg.mergeMethod}`];
  const result = gh(args, cfg.token, cfg.repository);
  if (!result.ok) {
    console.error(`::error::Failed to enable auto-merge: ${result.stderr.trim()}`);
    process.exit(1);
  }
  console.log(`Enabled auto-merge for pull request #${cfg.prNumber} (${cfg.mergeMethod}).`);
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
    console.error(`::error::Failed to disable auto-merge: ${result.stderr.trim()}`);
    process.exit(1);
  }
  console.log(`Disabled auto-merge for pull request #${cfg.prNumber}.`);
}

export function runAutoMerge(cfg: AutoMergeEnv): void {
  const decision = evaluateEligibility(cfg);
  if (!decision.eligible) {
    console.log(`Skipping auto-merge: ${decision.reason}`);
    disableAutoMerge(cfg);
    return;
  }

  if (decision.kind === "release") {
    const files = fetchPullRequestFiles(cfg);
    if (!releasePrFilesEligible(files)) {
      console.log("Skipping auto-merge: release PR changed files are outside the allowlist or version-only contract.");
      disableAutoMerge(cfg);
      return;
    }
    const versionGate = evaluateReleaseVersionGate(files, cfg.prBody);
    if (!versionGate.autoMerge) {
      const logReason = `Skipping auto-merge: ${versionGate.reason}.`;
      console.log(logReason);
      if ("majorHold" in versionGate && versionGate.majorHold) {
        ensureMajorHoldLabel(cfg, versionGate.reason);
      }
      disableAutoMerge(cfg);
      return;
    }
  }

  if (!reviewerAlreadyApproved(cfg)) {
    approvePullRequest(cfg);
  } else {
    console.log("Pull request already approved by the release app; skipping review.");
  }

  enableAutoMerge(cfg);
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