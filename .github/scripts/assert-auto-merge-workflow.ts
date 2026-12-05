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

if (!reusable.includes("types: [opened, synchronize, reopened, ready_for_review]")) {
  fail(
    REUSABLE,
    "must use pull_request types opened, synchronize, reopened, ready_for_review",
  );
}

if (!reusable.includes("pull_request_review:") || !reusable.includes("types: [submitted]")) {
  fail(REUSABLE, "must listen for pull_request_review submitted to re-run when reviews land");
}

if (reusable.includes("workflow_run:")) {
  fail(REUSABLE, "must not use workflow_run trigger (zizmor dangerous-triggers); use repository_dispatch or workflow_call after ci-passed");
}

if (
  !reusable.includes("repository_dispatch:") ||
  !reusable.includes("types: [auto-merge-ci-passed]")
) {
  fail(
    REUSABLE,
    "must listen for repository_dispatch auto-merge-ci-passed to re-run when CI finishes",
  );
}

if (!reusable.includes("github.event.pull_request.head.repo.full_name == github.repository")) {
  fail(REUSABLE, "must refuse fork pull_request / pull_request_review events (Sonar S7631)");
}

if (!reusable.includes("gh-api-paginate.ts")) {
  fail(REUSABLE, "must sparse-checkout gh-api-paginate.ts");
}

if (!reusable.includes("auto-merge-event-context.ts")) {
  fail(REUSABLE, "must sparse-checkout auto-merge-event-context.ts");
}

if (!reusable.includes("steps.pr-context.outputs.author_login == 'dependabot[bot]'")) {
  fail(
    REUSABLE,
    "Dependabot steps must gate on resolved pull request author login (not github.actor alone)",
  );
}

if (!reusable.includes("inputs.allow-human-prs")) {
  fail(REUSABLE, "must expose allow-human-prs workflow_call input");
}

if (!reusable.includes("dependabot-auto-merge-preflight.ts")) {
  fail(REUSABLE, "must sparse-checkout dependabot-auto-merge-preflight.ts");
}

if (!reusable.includes("auto-merge-repository-preflight.ts")) {
  fail(REUSABLE, "must sparse-checkout auto-merge-repository-preflight.ts");
}

if (!reusable.includes("id: repository-preflight")) {
  fail(REUSABLE, "must run repository ci-passed safety preflight before eligibility");
}

if (!reusable.includes("steps.repository-preflight.outputs.proceed == 'true'")) {
  fail(REUSABLE, "downstream steps must gate on repository safety preflight proceed");
}

if (!reusable.includes("id: dependabot-preflight")) {
  fail(REUSABLE, "must run Dependabot pull request preflight before fetch-metadata");
}

if (!reusable.includes("steps.dependabot-preflight.outputs.proceed == 'true'")) {
  fail(REUSABLE, "dependabot/fetch-metadata must run only when preflight proceed is true");
}

const requiredPinnedActions = [
  "dependabot/fetch-metadata",
  "actions/create-github-app-token",
];

for (const action of requiredPinnedActions) {
  if (!hasPinnedUsesAction(reusable, action)) {
    fail(REUSABLE, `missing pinned ${action}`);
  }
}

if (!reusable.includes("gh pr merge") && !reusable.includes("auto-merge.ts")) {
  fail(REUSABLE, "must enable merge through auto-merge.ts (gh pr merge --auto)");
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

if (!reusable.includes("Sync auto-merge state")) {
  fail(REUSABLE, "final step must sync auto-merge (enable or disable)");
}

const syncStep = /- name: Sync auto-merge state[\s\S]*?run: node/m.exec(reusable);
if (syncStep === null) {
  fail(REUSABLE, "missing Sync auto-merge state step");
} else if (syncStep[0].includes("auto-merge-eligibility.outputs.eligible")) {
  fail(
    REUSABLE,
    "Sync auto-merge state must run when ineligible so prior auto-merge can be disabled",
  );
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

if (
  !reusable.includes("PR_BODY: ${{ steps.pr-context.outputs.pr_body }}") &&
  !reusable.includes("PR_BODY: ${{ github.event.pull_request.body }}")
) {
  fail(REUSABLE, "must pass PR body for Release Please breaking-change detection");
}

if (!reusable.includes("DEPENDABOT_UPDATED_DEPENDENCIES_JSON")) {
  fail(
    REUSABLE,
    "must pass dependabot updated-dependencies-json for grouped Dependabot eligibility",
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