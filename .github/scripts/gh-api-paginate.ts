/**
 * Parse GitHub CLI `gh api --paginate --slurp` output (array of per-page JSON bodies).
 */

import { isRecord } from "./json-guards.ts";

export interface GhApiCheckRunLike {
  name?: string;
  status?: string;
  conclusion?: string | null;
}

export interface GhApiCheckRunPage {
  check_runs?: GhApiCheckRunLike[];
}

export function parseGhApiSlurpStdout(stdout: string): unknown[] {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) {
    return [];
  }
  const parsed: unknown = JSON.parse(trimmed);
  if (!Array.isArray(parsed)) {
    return [parsed];
  }
  return parsed;
}

function isGhApiCheckRunLike(value: unknown): value is GhApiCheckRunLike {
  if (!isRecord(value)) {
    return false;
  }
  if (value.name !== undefined && typeof value.name !== "string") {
    return false;
  }
  if (value.status !== undefined && typeof value.status !== "string") {
    return false;
  }
  if (
    value.conclusion !== undefined &&
    value.conclusion !== null &&
    typeof value.conclusion !== "string"
  ) {
    return false;
  }
  return true;
}

function isGhApiCheckRunPage(value: unknown): value is GhApiCheckRunPage {
  if (!isRecord(value)) {
    return false;
  }
  const checkRuns = value.check_runs;
  if (checkRuns === undefined) {
    return true;
  }
  if (!Array.isArray(checkRuns)) {
    return false;
  }
  for (const run of checkRuns) {
    if (!isGhApiCheckRunLike(run)) {
      return false;
    }
  }
  return true;
}

export function parseGhApiCheckRunSlurpPages(stdout: string): GhApiCheckRunPage[] {
  const pages: GhApiCheckRunPage[] = [];
  for (const entry of parseGhApiSlurpStdout(stdout)) {
    if (isGhApiCheckRunPage(entry)) {
      pages.push(entry);
    }
  }
  return pages;
}

export function flattenCheckRunsFromSlurpPages(
  pages: GhApiCheckRunPage[],
): GhApiCheckRunLike[] {
  const runs: GhApiCheckRunLike[] = [];
  for (const page of pages) {
    if (Array.isArray(page.check_runs)) {
      runs.push(...page.check_runs);
    }
  }
  return runs;
}

/** Flatten per-page JSON arrays from `gh api --paginate --slurp` (e.g. pull request lists). */
export function flattenJsonArrayPagesFromSlurp(stdout: string): unknown[] {
  const flattened: unknown[] = [];
  for (const page of parseGhApiSlurpStdout(stdout)) {
    if (Array.isArray(page)) {
      flattened.push(...page);
    }
  }
  return flattened;
}