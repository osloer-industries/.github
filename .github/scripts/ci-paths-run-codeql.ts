#!/usr/bin/env node
/**
 * Compute ci-paths-scope run-codeql GitHub Actions output.
 * Public repos: CodeQL on every pull_request (free runners). Private repos: off on PRs unless
 * changed paths match caller `codeql-pr-paths` globs; always on push / schedule / merge_group.
 */

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ZERO_BEFORE = "0000000000000000000000000000000000000000";
const GIT_EXECUTABLE = "/usr/bin/git";
const SAFE_PATH = "/usr/bin:/bin";

export function parseRepositoryPrivate(raw: string | undefined): boolean {
  const normalized = (raw ?? "").trim().toLowerCase();
  if (normalized === "true") {
    return true;
  }
  if (normalized === "false") {
    return false;
  }
  throw new Error(`REPOSITORY_PRIVATE must be "true" or "false" (got ${JSON.stringify(raw)})`);
}

export function parseCodeqlPrPathLines(raw: string | undefined): readonly string[] {
  if (raw === undefined || raw.trim().length === 0) {
    return [];
  }
  const patterns: string[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      continue;
    }
    patterns.push(trimmed);
  }
  return patterns;
}

/** Simple glob: `prefix/**`, `** /suffix`, or exact / single-segment `*`. */
export function pathMatchesCodeqlPrGlob(path: string, pattern: string): boolean {
  const normalized = pattern.trim();
  if (normalized.length === 0) {
    return false;
  }
  if (normalized.endsWith("/**")) {
    const prefix = normalized.slice(0, -3);
    return path === prefix || path.startsWith(`${prefix}/`);
  }
  if (normalized.startsWith("**/")) {
    const rest = normalized.slice(3);
    if (rest.startsWith("*.") && !rest.includes("*", 1)) {
      const ext = rest.slice(1);
      return path.endsWith(ext);
    }
    return path.endsWith(rest) || path.includes(`/${rest}`);
  }
  if (normalized.includes("*")) {
    const escaped = normalized
      .replaceAll("\\", String.raw`\\`)
      .replaceAll(".", String.raw`\.`)
      .replaceAll("**", "\0")
      .replaceAll("*", "[^/]*")
      .replaceAll("\0", ".*");
    return new RegExp(`^${escaped}$`, "u").test(path);
  }
  return path === normalized;
}

export function changedPathMatchesCodeqlPrPaths(
  changedPaths: readonly string[],
  patterns: readonly string[],
): boolean {
  if (patterns.length === 0) {
    return false;
  }
  for (const path of changedPaths) {
    for (const pattern of patterns) {
      if (pathMatchesCodeqlPrGlob(path, pattern)) {
        return true;
      }
    }
  }
  return false;
}

export function resolveRunCodeql(
  eventName: string,
  runFullCi: boolean,
  repositoryPrivate: boolean,
  changedPaths: readonly string[],
  codeqlPrPaths: readonly string[],
): boolean {
  if (!runFullCi) {
    return false;
  }
  const event = eventName.trim();
  if (event !== "pull_request") {
    return true;
  }
  if (!repositoryPrivate) {
    return true;
  }
  return changedPathMatchesCodeqlPrPaths(changedPaths, codeqlPrPaths);
}

function listChangedPaths(baseSha: string): string[] {
  const out = execFileSync(
    GIT_EXECUTABLE,
    ["diff", "--name-only", `${baseSha}...HEAD`],
    {
      encoding: "utf8",
      env: { PATH: SAFE_PATH },
    },
  );
  return out
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function main(): void {
  const runFullCi = (process.env.RUN_FULL_CI ?? "").trim() === "true";
  const eventName = (process.env.GITHUB_EVENT_NAME ?? "").trim();
  const repositoryPrivate = parseRepositoryPrivate(process.env.REPOSITORY_PRIVATE);
  const codeqlPrPaths = parseCodeqlPrPathLines(process.env.CODEQL_PR_PATHS);

  let changedPaths: string[] = [];
  if (eventName === "pull_request" && repositoryPrivate && codeqlPrPaths.length > 0) {
    let base = (process.env.PULL_REQUEST_BASE_SHA ?? "").trim();
    if (base.length === 0) {
      base = (process.env.GITHUB_EVENT_BEFORE ?? "").trim();
    }
    if (base.length > 0 && base !== ZERO_BEFORE) {
      changedPaths = listChangedPaths(base);
    }
  }

  const value = resolveRunCodeql(
    eventName,
    runFullCi,
    repositoryPrivate,
    changedPaths,
    codeqlPrPaths,
  );
  process.stdout.write(`run-codeql=${value ? "true" : "false"}\n`);
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}