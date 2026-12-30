#!/usr/bin/env node
/**
 * Compute ci-paths-scope run-codeql GitHub Actions output (CodeQL off pull_request).
 */

import { fileURLToPath } from "node:url";

export function resolveRunCodeql(eventName: string, runFullCi: boolean): boolean {
  if (!runFullCi) {
    return false;
  }
  if (eventName.trim() === "pull_request") {
    return false;
  }
  return true;
}

function main(): void {
  const runFullCi = (process.env.RUN_FULL_CI ?? "").trim() === "true";
  const eventName = (process.env.GITHUB_EVENT_NAME ?? "").trim();
  const value = resolveRunCodeql(eventName, runFullCi);
  process.stdout.write(`run-codeql=${value ? "true" : "false"}\n`);
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}