/**
 * Contract: draft PRs skip CodeQL; ready PRs run when full CI runs.
 */
import { resolveRunCodeql } from "./ci-paths-run-codeql.ts";

if (resolveRunCodeql("pull_request", true, true)) {
  console.error(
    "::error::ci-paths-run-codeql must return run-codeql=false on draft pull_request when run-full-ci is true",
  );
  process.exit(1);
}

if (!resolveRunCodeql("pull_request", true, false)) {
  console.error(
    "::error::ci-paths-run-codeql must return run-codeql=true on ready pull_request when run-full-ci is true",
  );
  process.exit(1);
}

console.log("ci-paths-run-codeql draft PR contract OK");