import type { AgentWorkflowFinding } from "./assert-agent-workflows-types.ts";
import type { ParsedStep } from "./workflow-yaml-scan.ts";

const MIN_CLAUDE_ACTION_VERSION = { major: 1, minor: 0, patch: 276 } as const;

const FORBIDDEN_CLAUDE_ARG_SNIPPETS = [
  "Bash(*)",
  "Bash(git",
  "Bash(gh",
  "Bash(curl",
  "Bash(wget",
  "Bash(npm",
  "Bash(npx",
  "Bash(node",
  "Bash(python",
  "Bash(bash",
  "Bash(sh",
  "--dangerously-skip-permissions",
  "bypassPermissions",
] as const;

const PATCH_PRODUCING_JOB_IDS = new Set<string>(["publish", "apply-patch", "apply-patches"]);

const CLAUDE_REQUIRED_ARGS = ["--allowedTools", "--max-turns", "--max-budget-usd"] as const;

function compareVersion(
  a: { major: number; minor: number; patch: number },
  b: { major: number; minor: number; patch: number },
): number {
  if (a.major !== b.major) {
    return a.major - b.major;
  }
  if (a.minor !== b.minor) {
    return a.minor - b.minor;
  }
  return a.patch - b.patch;
}

function parseVersionComment(text: string): { major: number; minor: number; patch: number } | null {
  const match = /#\s*v(\d+)\.(\d+)\.(\d+)/.exec(text);
  if (match === null) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

function pushFinding(
  findings: AgentWorkflowFinding[],
  file: string,
  line: number,
  message: string,
): void {
  findings.push({ file, line, message });
}

function claudeArgsInvalidWrite(claudeArgs: string): string | null {
  if (/\bWrite\b/.test(claudeArgs) && !/\bWrite\s*\(\s*\//.test(claudeArgs)) {
    return "claude_args must not contain unscoped Write (use Write(/path/…) only)";
  }
  return null;
}

function checkClaudeArgs(findings: AgentWorkflowFinding[], file: string, line: number, claudeArgs: string): void {
  for (const required of CLAUDE_REQUIRED_ARGS) {
    if (!claudeArgs.includes(required)) {
      pushFinding(findings, file, line, `claude_args must include ${required}`);
    }
  }
  for (const forbidden of FORBIDDEN_CLAUDE_ARG_SNIPPETS) {
    if (claudeArgs.includes(forbidden)) {
      pushFinding(findings, file, line, `claude_args must not include ${forbidden}`);
    }
  }
  const writeIssue = claudeArgsInvalidWrite(claudeArgs);
  if (writeIssue !== null) {
    pushFinding(findings, file, line, writeIssue);
  }
}

function checkClaudeTrustInputs(findings: AgentWorkflowFinding[], file: string, line: number, step: ParsedStep): void {
  const showFull = step.withEntries.get("show_full_output") ?? step.withEntries.get("show-full-output");
  if (showFull?.replace(/['"]/g, "") === "true") {
    pushFinding(findings, file, line, "show_full_output must not be true");
  }
  if (step.withEntries.has("allowed_non_write_users") || step.withEntries.has("allowed-non-write-users")) {
    pushFinding(findings, file, line, "allowed_non_write_users must be absent");
  }
  const allowedBots = step.withEntries.get("allowed_bots") ?? step.withEntries.get("allowed-bots");
  if (allowedBots?.replace(/['"]/g, "") === "*") {
    pushFinding(findings, file, line, "allowed_bots must not be '*'");
  }
  const restrictPrs =
    step.withEntries.get("restrict_untrusted_prs") ?? step.withEntries.get("restrict-untrusted-prs");
  if (restrictPrs?.replace(/['"]/g, "") === "false") {
    pushFinding(findings, file, line, "restrict_untrusted_prs must not be false");
  }
}

export function checkClaudeStep(
  file: string,
  absoluteLine: number,
  step: ParsedStep,
  usesLine: string,
): AgentWorkflowFinding[] {
  const findings: AgentWorkflowFinding[] = [];
  const version = parseVersionComment(usesLine);
  if (version === null || compareVersion(version, MIN_CLAUDE_ACTION_VERSION) < 0) {
    pushFinding(
      findings,
      file,
      absoluteLine,
      `claude-code-action pin comment must be >= v${MIN_CLAUDE_ACTION_VERSION.major}.${MIN_CLAUDE_ACTION_VERSION.minor}.${MIN_CLAUDE_ACTION_VERSION.patch}`,
    );
  }

  const token =
    step.withEntries.get("github_token") ?? step.withEntries.get("github-token") ?? null;
  if (token === null || !token.includes("github.token")) {
    pushFinding(
      findings,
      file,
      absoluteLine,
      "claude-code-action must set github_token: ${{ github.token }} explicitly",
    );
  }

  const claudeArgs = step.withEntries.get("claude_args") ?? step.withEntries.get("claude-args") ?? "";
  checkClaudeArgs(findings, file, absoluteLine, claudeArgs);
  checkClaudeTrustInputs(findings, file, absoluteLine, step);
  return findings;
}

export function checkCodexStep(
  file: string,
  absoluteLine: number,
  step: ParsedStep,
  jobId: string,
): AgentWorkflowFinding[] {
  const findings: AgentWorkflowFinding[] = [];
  const safety = step.withEntries.get("safety-strategy") ?? step.withEntries.get("safety_strategy");
  if (safety?.replace(/['"]/g, "") === "unsafe") {
    pushFinding(findings, file, absoluteLine, "codex-action safety-strategy must not be unsafe");
  }
  const allowUsers = step.withEntries.get("allow-users") ?? step.withEntries.get("allow_users");
  if (allowUsers?.replace(/['"]/g, "") === "*") {
    pushFinding(findings, file, absoluteLine, "codex-action allow-users must not be '*'");
  }
  if (PATCH_PRODUCING_JOB_IDS.has(jobId)) {
    return findings;
  }
  const profile = step.withEntries.get("permission-profile") ?? step.withEntries.get("permission_profile");
  const sandbox = step.withEntries.get("sandbox");
  const readOnlyProfile = profile?.includes(":read-only") === true || profile?.includes("read-only") === true;
  const readOnlySandbox = sandbox?.replace(/['"]/g, "") === "read-only";
  if (!readOnlyProfile && !readOnlySandbox) {
    pushFinding(
      findings,
      file,
      absoluteLine,
      'codex-action must set permission-profile: ":read-only" or sandbox: read-only (except allowlisted patch-producing jobs)',
    );
  }
  return findings;
}