#!/usr/bin/env node
/**
 * Avoid dependabot/fetch-metadata failures on ineligible Dependabot pull requests
 * (mixed commit authors, tampered branches). Exits 0 with GitHub Actions outputs when
 * metadata should not be fetched; exits 1 on genuine API failures.
 */
import { appendFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  DEPENDABOT_LOGIN,
  type DependabotUpdatedDependencyLike,
} from "./auto-merge-eligibility.ts";
import { isRecord } from "./json-guards.ts";

const GH_BIN_CANDIDATES = ["/usr/bin/gh", "/bin/gh"] as const;

export interface PullRequestCommitLike {
  commit?: {
    message?: string;
    verification?: { verified?: boolean; reason?: string | null };
  };
  author?: { login?: string | null };
  committer?: { login?: string | null };
}

export function isPullRequestCommitLike(value: unknown): value is PullRequestCommitLike {
  if (!isRecord(value)) {
    return false;
  }
  const author = value.author;
  if (author !== undefined && author !== null && !isRecord(author)) {
    return false;
  }
  const commit = value.commit;
  if (commit !== undefined && !isRecord(commit)) {
    return false;
  }
  return true;
}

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

function ghApi(
  path: string,
  token: string,
  repository: string,
): { ok: boolean; stdout: string; stderr: string } {
  const result = spawnSync(
    resolveGhBinary(),
    ["api", path, "--paginate"],
    {
      encoding: "utf8",
      env: { ...process.env, GH_TOKEN: token, GITHUB_REPOSITORY: repository },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  return {
    ok: result.status === 0,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function dependabotLoginMatches(login: string | null | undefined): boolean {
  return (login ?? "").trim().toLowerCase() === DEPENDABOT_LOGIN.toLowerCase();
}

/** GitHub's committer login when it signs commits on behalf of Dependabot (web-flow). */
const GITHUB_WEB_FLOW_LOGIN = "web-flow";

function githubWebFlowLoginMatches(login: string | null | undefined): boolean {
  return (login ?? "").trim().toLowerCase() === GITHUB_WEB_FLOW_LOGIN.toLowerCase();
}

function verificationDetail(reason: string | null | undefined): string {
  if (typeof reason !== "string" || reason.length === 0) {
    return "";
  }
  return ` (${reason})`;
}

function nonDependabotCommitterTrustFailure(
  committerLogin: string,
  verification: NonNullable<PullRequestCommitLike["commit"]>["verification"],
): { proceed: false; reason: string } | null {
  if (githubWebFlowLoginMatches(committerLogin)) {
    if (verification?.verified !== true) {
      return {
        proceed: false,
        reason: `Dependabot pull request includes a GitHub-signed commit without a verified signature${verificationDetail(verification?.reason)}; skipping auto-merge metadata fetch.`,
      };
    }
    return null;
  }
  return {
    proceed: false,
    reason: `Dependabot pull request includes a commit recommitted by ${JSON.stringify(committerLogin)}; skipping auto-merge metadata fetch.`,
  };
}

function trustSingleDependabotCommit(
  commit: PullRequestCommitLike,
): { proceed: true } | { proceed: false; reason: string } {
  const authorLogin = (commit.author?.login ?? "").trim();
  if (authorLogin.length === 0) {
    return {
      proceed: false,
      reason: "Dependabot pull request includes a commit with no GitHub author login.",
    };
  }
  if (!dependabotLoginMatches(authorLogin)) {
    return {
      proceed: false,
      reason: `Dependabot pull request includes commits from ${JSON.stringify(authorLogin)}; skipping auto-merge metadata fetch.`,
    };
  }

  const committerLogin = (commit.committer?.login ?? "").trim();
  const verification = commit.commit?.verification;
  if (committerLogin.length > 0 && !dependabotLoginMatches(committerLogin)) {
    const committerFailure = nonDependabotCommitterTrustFailure(committerLogin, verification);
    if (committerFailure !== null) {
      return committerFailure;
    }
  }
  if (verification && verification.verified !== true) {
    return {
      proceed: false,
      reason: `Dependabot pull request includes a commit without a verified Dependabot signature${verificationDetail(verification.reason)}; skipping auto-merge metadata fetch.`,
    };
  }
  return { proceed: true };
}

export function dependabotCommitsTrustworthy(
  commits: PullRequestCommitLike[],
): { proceed: true } | { proceed: false; reason: string } {
  if (commits.length === 0) {
    return { proceed: false, reason: "Dependabot pull request has no commits." };
  }
  for (const commit of commits) {
    const trust = trustSingleDependabotCommit(commit);
    if (!trust.proceed) {
      return trust;
    }
  }
  return { proceed: true };
}

const UPDATE_TYPE_PREFIX = "version-update:semver-";
const DEPENDENCY_GROUP_PREFIX = "dependency-group:";
const UPDATE_TYPE_LABEL_PREFIX = "update-type:";

export type DependabotSemverLevel = "patch" | "minor" | "major";

function semverLevelFromUpdateTypeToken(token: string): DependabotSemverLevel | null {
  const normalized = token.trim().toLowerCase();
  if (!normalized.startsWith(UPDATE_TYPE_PREFIX)) {
    return null;
  }
  const level = normalized.slice(UPDATE_TYPE_PREFIX.length).trim();
  if (level === "patch" || level === "minor" || level === "major") {
    return level;
  }
  return null;
}

export function semverLevelsInMessage(message: string): Set<DependabotSemverLevel> {
  const levels = new Set<DependabotSemverLevel>();
  for (const line of message.split("\n")) {
    const trimmed = line.trim();
    let updateTypeLine = trimmed;
    if (trimmed.toLowerCase().startsWith(UPDATE_TYPE_LABEL_PREFIX)) {
      updateTypeLine = trimmed.slice(UPDATE_TYPE_LABEL_PREFIX.length).trim();
    }
    const level = semverLevelFromUpdateTypeToken(updateTypeLine);
    if (level !== null) {
      levels.add(level);
    }
  }
  return levels;
}

export function semverLevelsInPullRequest(
  commits: PullRequestCommitLike[],
): Set<DependabotSemverLevel> {
  const levels = new Set<DependabotSemverLevel>();
  for (const commit of commits) {
    const message = commit.commit?.message ?? "";
    for (const level of semverLevelsInMessage(message)) {
      levels.add(level);
    }
  }
  return levels;
}

function dominantUpdateType(levels: Set<DependabotSemverLevel>): string {
  if (levels.has("major")) {
    return "version-update:semver-major";
  }
  if (levels.has("minor")) {
    return "version-update:semver-minor";
  }
  if (levels.has("patch")) {
    return "version-update:semver-patch";
  }
  return "";
}

export function dependabotMetadataFromLine(line: string): {
  updateType: string;
  dependencyGroup: string;
} {
  const trimmed = line.trim();
  let updateTypeLine = trimmed;
  if (trimmed.toLowerCase().startsWith(UPDATE_TYPE_LABEL_PREFIX)) {
    updateTypeLine = trimmed.slice(UPDATE_TYPE_LABEL_PREFIX.length).trim();
  }
  const level = semverLevelFromUpdateTypeToken(updateTypeLine);
  if (level !== null) {
    return { updateType: `version-update:semver-${level}`, dependencyGroup: "" };
  }
  if (trimmed.startsWith(UPDATE_TYPE_PREFIX)) {
    const directLevel = trimmed.slice(UPDATE_TYPE_PREFIX.length).trim().toLowerCase();
    if (directLevel === "patch" || directLevel === "minor" || directLevel === "major") {
      return { updateType: trimmed, dependencyGroup: "" };
    }
  }
  if (trimmed.startsWith(DEPENDENCY_GROUP_PREFIX)) {
    const group = trimmed.slice(DEPENDENCY_GROUP_PREFIX.length).trim();
    if (group.length > 0) {
      return { updateType: "", dependencyGroup: group };
    }
  }
  return { updateType: "", dependencyGroup: "" };
}

export function parseDependabotCommitMetadata(message: string): {
  updateType: string;
  dependencyGroup: string;
} {
  let updateType = "";
  let dependencyGroup = "";
  for (const line of message.split("\n")) {
    const parsed = dependabotMetadataFromLine(line);
    if (parsed.updateType.length > 0) {
      updateType = parsed.updateType;
    }
    if (parsed.dependencyGroup.length > 0) {
      dependencyGroup = parsed.dependencyGroup;
    }
  }
  return { updateType, dependencyGroup };
}

function dependencyNameFromBumpSubject(subject: string): string {
  const trimmed = subject.trim();
  if (trimmed.length === 0) {
    return "(unknown dependency)";
  }
  if (!trimmed.toLowerCase().startsWith("bump ")) {
    return trimmed;
  }
  const rest = trimmed.slice(5).trim();
  const fromIdx = rest.toLowerCase().indexOf(" from ");
  if (fromIdx > 0) {
    return rest.slice(0, fromIdx).trim();
  }
  const groupMatch = /^the (.+) group\b/i.exec(rest);
  if (groupMatch?.[1]) {
    return groupMatch[1].trim();
  }
  const firstToken = rest.split(/\s+/)[0];
  return firstToken && firstToken.length > 0 ? firstToken : "(unknown dependency)";
}

function updateTypesFromCommitMessage(message: string): string[] {
  const types: string[] = [];
  for (const line of message.split("\n")) {
    const parsed = dependabotMetadataFromLine(line);
    if (parsed.updateType.length > 0) {
      types.push(parsed.updateType);
    }
  }
  return types;
}

/**
 * Build fetch-metadata-shaped updated-dependencies JSON from verified Dependabot commits.
 */
export function dependabotUpdatedDependenciesFromCommits(
  commits: PullRequestCommitLike[],
): DependabotUpdatedDependencyLike[] {
  const entries: DependabotUpdatedDependencyLike[] = [];
  for (const commit of commits) {
    const message = commit.commit?.message ?? "";
    const subject = message.split("\n")[0] ?? "";
    const baseName = dependencyNameFromBumpSubject(subject);
    const typesInMessage = updateTypesFromCommitMessage(message);
    if (typesInMessage.length === 0) {
      continue;
    }
    if (typesInMessage.length === 1) {
      const onlyType = typesInMessage[0];
      if (onlyType !== undefined) {
        entries.push({ dependencyName: baseName, updateType: onlyType });
      }
      continue;
    }
    for (let i = 0; i < typesInMessage.length; i++) {
      const type = typesInMessage[i];
      if (type === undefined) {
        continue;
      }
      entries.push({
        dependencyName: `${baseName} [${i + 1}/${typesInMessage.length}]`,
        updateType: type,
      });
    }
  }
  return entries;
}

export function dependabotUpdatedDependenciesJsonFromCommits(
  commits: PullRequestCommitLike[],
): string {
  const entries = dependabotUpdatedDependenciesFromCommits(commits);
  if (entries.length === 0) {
    return "";
  }
  return JSON.stringify(entries);
}

export function assessDependabotPullRequest(
  commits: PullRequestCommitLike[],
): {
  proceed: boolean;
  reason: string;
  updateType: string;
  dependencyGroup: string;
} {
  const trust = dependabotCommitsTrustworthy(commits);
  if (!trust.proceed) {
    return {
      proceed: false,
      reason: trust.reason,
      updateType: "",
      dependencyGroup: "",
    };
  }
  const levels = semverLevelsInPullRequest(commits);
  if (levels.has("major")) {
    return {
      proceed: true,
      reason: "",
      updateType: "version-update:semver-major",
      dependencyGroup: parseDependabotCommitMetadata(
        commits.at(-1)?.commit?.message ?? "",
      ).dependencyGroup,
    };
  }

  const newest = commits.at(-1)?.commit?.message ?? "";
  const metadata = parseDependabotCommitMetadata(newest);
  const updateType =
    metadata.updateType.length > 0 ? metadata.updateType : dominantUpdateType(levels);
  return {
    proceed: true,
    reason: "",
    updateType,
    dependencyGroup: metadata.dependencyGroup,
  };
}

function writeOutput(name: string, value: string): void {
  const outputPath = (process.env.GITHUB_OUTPUT ?? "").trim();
  if (outputPath.length === 0) {
    return;
  }
  const escaped = value.replaceAll("\n", "%0A");
  appendFileSync(outputPath, `${name}=${escaped}\n`, "utf8");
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

function loadDependabotCommitsFromApi(
  repository: string,
  prNumber: number,
  token: string,
): PullRequestCommitLike[] {
  const result = ghApi(
    `repos/${repository}/pulls/${prNumber}/commits`,
    token,
    repository,
  );
  if (!result.ok) {
    console.error(`::error::Failed to list pull request commits: ${result.stderr.trim()}`);
    process.exit(1);
    throw new Error("Failed to list pull request commits");
  }
  try {
    return parsePullRequestCommits(result.stdout);
  } catch {
    console.error("::error::Failed to parse pull request commits JSON from gh api.");
    process.exit(1);
    throw new Error("Failed to parse pull request commits JSON");
  }
}

function main(): void {
  const token = (process.env.GITHUB_TOKEN ?? "").trim();
  const repository = (process.env.GITHUB_REPOSITORY ?? "").trim();
  const prNumber = Number(process.env.PULL_REQUEST_NUMBER ?? "");
  if (token.length === 0) {
    console.error("::error::GITHUB_TOKEN is required.");
    process.exit(1);
  }
  if (!repository.includes("/") || !Number.isInteger(prNumber) || prNumber <= 0) {
    console.error("::error::GITHUB_REPOSITORY and PULL_REQUEST_NUMBER are required.");
    process.exit(1);
  }

  const commits = loadDependabotCommitsFromApi(repository, prNumber, token);
  const decision = assessDependabotPullRequest(commits);
  writeOutput("proceed", decision.proceed ? "true" : "false");
  writeOutput("skip-reason", decision.reason);
  writeOutput("update-type", decision.updateType);
  writeOutput("dependency-group", decision.dependencyGroup);

  if (!decision.proceed) {
    console.log(`Skipping Dependabot metadata fetch: ${decision.reason}`);
    return;
  }
  if (decision.updateType.length === 0) {
    console.log(
      "Dependabot commit metadata did not include a semver update type; eligibility check will decide.",
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}