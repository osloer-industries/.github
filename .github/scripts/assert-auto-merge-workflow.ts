/**
 * Contract checks for auto-merge reusable workflow wiring that workflow-security
 * (actionlint + zizmor) does not enforce: sparse-checkout scripts, preflights,
 * gh --auto/--disable-auto only via auto-merge.ts, and org merge gates.
 */
import { readRequiredFile } from "./read-required-file.ts";

const REUSABLE = ".github/workflows/auto-merge.yml";

const FULL_SHA_RE = /@[0-9a-f]{40}\s+#\s+v[\d.]+\s*$/;

function linesWithUses(yaml: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  const lines = yaml.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.includes("uses:")) {
      out.push({ line: i + 1, text: line.trim() });
    }
  }
  return out;
}

function usesLineHasFullShaPin(text: string): boolean {
  return FULL_SHA_RE.exec(text) !== null;
}

function hasPinnedUsesAction(yaml: string, action: string): boolean {
  for (const { text } of linesWithUses(yaml)) {
    if (!text.includes(`uses: ${action}@`)) {
      continue;
    }
    if (usesLineHas40CharSha(text) && usesLineHasFullShaPin(text)) {
      return true;
    }
  }
  return false;
}

function usesLineHas40CharSha(text: string): boolean {
  const at = text.indexOf("@");
  if (at < 0) {
    return false;
  }
  const sha = text.slice(at + 1, at + 41);
  if (sha.length !== 40) {
    return false;
  }
  for (const ch of sha) {
    const code = ch.codePointAt(0);
    if (code === undefined) {
      return false;
    }
    const isDigit = code >= 48 && code <= 57;
    const isLowerHex = code >= 97 && code <= 102;
    if (!isDigit && !isLowerHex) {
      return false;
    }
  }
  return true;
}

function scriptCallsGhPrMergeAuto(script: string): boolean {
  return (
    script.includes('"pr"') &&
    script.includes('"merge"') &&
    script.includes('"--auto"') &&
    script.includes("gh(")
  );
}

function scriptCallsGhPrMergeDisableAuto(script: string): boolean {
  return script.includes('"--disable-auto"') && script.includes("gh(");
}

function reusableChecksOutCallerPrCode(yaml: string): boolean {
  const lines = yaml.split("\n");
  let inCheckoutStep = false;
  let checkoutPinsOrgReusables = false;
  let refsPullRequest = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("- uses: actions/checkout@")) {
      inCheckoutStep = true;
      checkoutPinsOrgReusables = false;
      refsPullRequest = false;
      continue;
    }
    if (inCheckoutStep && trimmed.startsWith("- ")) {
      inCheckoutStep = false;
    }
    if (!inCheckoutStep) {
      continue;
    }
    if (trimmed.includes("repository: osloer-industries/.github")) {
      checkoutPinsOrgReusables = true;
    }
    if (trimmed.includes("github.event.pull_request")) {
      refsPullRequest = true;
    }
  }
  return !checkoutPinsOrgReusables && refsPullRequest;
}

let failed = false;

function fail(path: string, message: string): void {
  console.error(`::error::${path}: ${message}`);
  failed = true;
}

const reusable = readRequiredFile(REUSABLE);

if (!reusable.includes('cron: "15 6,12,18 * * *"')) {
  fail(
    REUSABLE,
    "must run on trusted schedule (15 6,12,18 * * * — 06:15, 12:15, 18:15 UTC; no pull_request)",
  );
}

if (!reusable.includes("workflow_dispatch:")) {
  fail(REUSABLE, "must allow workflow_dispatch for manual auto-merge sweeps");
}

if (reusable.includes("pull_request:") || reusable.includes("pull_request_review:")) {
  fail(
    REUSABLE,
    "must not use pull_request or pull_request_review (RELEASE_APP_PRIVATE_KEY must not run on PR refs)",
  );
}

if (reusable.includes("repository_dispatch:")) {
  fail(
    REUSABLE,
    "must not use repository_dispatch for auto-merge (callers must not re-trigger from pull_request CI)",
  );
}

if (reusable.includes("workflow_run:") || reusable.includes("pull_request_target:")) {
  fail(REUSABLE, "must not use workflow_run or pull_request_target (zizmor dangerous-triggers)");
}

if (!reusable.includes("environment:") || !reusable.includes("osloer-reviewer")) {
  fail(
    REUSABLE,
    "auto-merge job must use environment osloer-reviewer so RELEASE_APP_PRIVATE_KEY is main-only",
  );
}

if (!reusable.includes("inputs.reviewer-environment")) {
  fail(REUSABLE, "must expose reviewer-environment workflow_call input");
}

if (!reusable.includes("gh-api-paginate.ts")) {
  fail(REUSABLE, "must sparse-checkout gh-api-paginate.ts");
}

if (!reusable.includes("auto-merge-schedule-runner.ts")) {
  fail(REUSABLE, "must sparse-checkout auto-merge-schedule-runner.ts");
}

if (!reusable.includes("auto-merge-repository-preflight.ts")) {
  fail(REUSABLE, "must sparse-checkout auto-merge-repository-preflight.ts");
}

if (!reusable.includes("dependabot-auto-merge-preflight.ts")) {
  fail(REUSABLE, "must sparse-checkout dependabot-auto-merge-preflight.ts");
}

if (!reusable.includes("inputs.allow-human-prs")) {
  fail(REUSABLE, "must expose allow-human-prs workflow_call input");
}

const requiredPinnedActions = ["actions/create-github-app-token"] as const;

for (const action of requiredPinnedActions) {
  if (!hasPinnedUsesAction(reusable, action)) {
    fail(REUSABLE, `missing pinned ${action}`);
  }
}

if (!reusable.includes("auto-merge.ts")) {
  fail(REUSABLE, "must sync merge state through auto-merge.ts");
}

const script = readRequiredFile(".github/scripts/auto-merge.ts");
if (!scriptCallsGhPrMergeAuto(script)) {
  fail(".github/scripts/auto-merge.ts", 'must call gh(["pr", "merge", ..., "--auto", ...]) only');
}

if (!scriptCallsGhPrMergeDisableAuto(script)) {
  fail(".github/scripts/auto-merge.ts", 'must call gh pr merge --disable-auto when eligibility fails');
}

if (!script.includes("GH_REPO")) {
  fail(
    ".github/scripts/auto-merge.ts",
    "ghEnv must set GH_REPO so pr review/merge work without a workspace git repo",
  );
}

if (!reusable.includes("Sync auto-merge for open pull requests")) {
  fail(REUSABLE, "must run scheduled open-pull-request auto-merge sync step");
}

if (!reusable.includes("GITHUB_CHECKS_READ_TOKEN: ${{ secrets.GITHUB_TOKEN }}")) {
  fail(REUSABLE, "sync must pass GITHUB_TOKEN for checks:read API calls");
}

if (reusable.includes("persist-credentials: true")) {
  fail(REUSABLE, "checkout must not set persist-credentials: true");
}

if (reusableChecksOutCallerPrCode(reusable)) {
  fail(REUSABLE, "must not checkout pull request code from the caller repository");
}

if (!reusable.includes("permission-pull-requests: write")) {
  fail(REUSABLE, "create-github-app-token must request permission-pull-requests: write");
}

if (!reusable.includes("permission-issues: write")) {
  fail(REUSABLE, "create-github-app-token must request permission-issues: write (release:major-hold label)");
}

if (!script.includes("evaluateDependabotUpdateEligibility")) {
  fail(".github/scripts/auto-merge.ts", "must use evaluateDependabotUpdateEligibility for Dependabot PRs");
}
if (!script.includes("dependabotUpdatedDependenciesJson")) {
  fail(
    ".github/scripts/auto-merge.ts",
    "must accept dependabotUpdatedDependenciesJson for grouped Dependabot eligibility",
  );
}

const scheduleRunner = readRequiredFile(".github/scripts/auto-merge-schedule-runner.ts");
if (!scheduleRunner.includes("dependabotUpdatedDependenciesJson")) {
  fail(
    ".github/scripts/auto-merge-schedule-runner.ts",
    "must populate dependabotUpdatedDependenciesJson from commit metadata for grouped PRs",
  );
}

if (!reusable.includes("release-please-version-gate.ts")) {
  fail(REUSABLE, "must sparse-checkout release-please-version-gate.ts");
}

const gateScript = readRequiredFile(".github/scripts/release-please-version-gate.ts");
if (!gateScript.includes("RELEASE_MAJOR_HOLD_LABEL")) {
  fail(".github/scripts/release-please-version-gate.ts", "must define release:major-hold label");
}

if (!reusable.includes("job.workflow_sha || github.sha")) {
  fail(REUSABLE, "script checkout must use job.workflow_sha with github.sha fallback");
}

if (reusable.includes("inputs.merge-method || 'merge'")) {
  fail(
    REUSABLE,
    "MERGE_METHOD fallback must be squash to match merge-method input default",
  );
}

if (!reusable.includes("inputs.merge-method || 'squash'")) {
  fail(REUSABLE, "MERGE_METHOD must fall back to squash when merge-method input is empty");
}

if (failed) {
  process.exit(1);
}

console.log("auto-merge workflow contracts OK.");