/**
 * Contract: public-repo pull_request events must keep run-codeql true when full CI runs.
 */
import { resolveRunCodeql } from "./ci-paths-run-codeql.ts";

if (!resolveRunCodeql("pull_request", true, false, [], [])) {
  console.error(
    "::error::ci-paths-run-codeql must return run-codeql=true on pull_request for public repos when run-full-ci is true",
  );
  process.exit(1);
}

console.log("ci-paths-run-codeql public pull_request contract OK");