#!/usr/bin/env node
/**
 * Compute ci-paths-scope run-codeql GitHub Actions output.
 * Skips CodeQL on draft pull_request events; runs on ready (non-draft) PRs and on
 * push / schedule / merge_group when full CI runs.
 */

import { fileURLToPath } from "node:url";

export function parsePullRequestDraft(raw: string | undefined): boolean {
  const normalized = (raw ?? "").trim().toLowerCase();
  if (normalized === "true") {
    return true;
  }
  if (normalized === "false" || normalized.length === 0) {
    return false;
  }
  throw new Error(
    `PULL_REQUEST_DRAFT must be "true" or "false" (got ${JSON.stringify(raw)})`,
  );
}

export function resolveRunCodeql(
  eventName: string,
  runFullCi: boolean,
  pullRequestDraft: boolean,
): boolean {
  if (!runFullCi) {
    return false;
  }
  const event = eventName.trim();
  if (event !== "pull_request") {
    return true;
  }
  return !pullRequestDraft;
}

function main(): void {
  const runFullCi = (process.env.RUN_FULL_CI ?? "").trim() === "true";
  const eventName = (process.env.GITHUB_EVENT_NAME ?? "").trim();
  const pullRequestDraft = parsePullRequestDraft(process.env.PULL_REQUEST_DRAFT);
  const value = resolveRunCodeql(eventName, runFullCi, pullRequestDraft);
  process.stdout.write(`run-codeql=${value ? "true" : "false"}\n`);
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}