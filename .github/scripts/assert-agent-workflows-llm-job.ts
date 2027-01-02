import type { AgentWorkflowFinding } from "./assert-agent-workflows-types.ts";
import { checkClaudeStep, checkCodexStep } from "./assert-agent-workflows-step-rules.ts";
import {
  findPermissions,
  jobLines,
  listStepSpans,
  parseStep,
  type JobSpan,
  type ParsedStep,
} from "./workflow-yaml-scan.ts";

const ALLOWED_LLM_SECRETS = new Set([
  "AI_REVIEW_API_KEY",
  "OPENROUTER_API_KEY_REVIEWER",
  "ANTHROPIC_API_KEY",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "OPENAI_API_KEY",
]);

const FORBIDDEN_SECRET_MARKERS = ["RELEASE_APP_PRIVATE_KEY", "AGENT_APP_PRIVATE_KEY"] as const;

const REPO_RUN_PATTERNS = [
  /\bnpm ci\b/,
  /\bnpm install\b/,
  /\bnpm run\b/,
  /\bnpx\b/,
  /\bmake\b/,
  /\bnode\s+\./,
  /\bnode\s+\$\{\{\s*github\.workspace/,
  /\bbash\s+\./,
  /\bbash\s+\$\{\{\s*github\.workspace/,
] as const;

const REUSABLES_SCRIPT_PREFIXES = ["reusables/", "$RUNNER_TEMP", "${{ runner.temp }}"] as const;

const CLASSIFIED_LLM_ACTION_PREFIXES = [
  "anthropics/claude-code-action@",
  "anthropics/claude-code-base-action@",
  "openai/codex-action@",
] as const;

function isClassifiedLlmUses(uses: string): boolean {
  return CLASSIFIED_LLM_ACTION_PREFIXES.some((prefix) => uses.includes(prefix));
}

function isUnclassifiedLlmUses(uses: string): boolean {
  if (isClassifiedLlmUses(uses)) {
    return false;
  }
  const lower = uses.toLowerCase();
  return (
    lower.includes("claude") ||
    lower.includes("codex") ||
    lower.includes("openhands") ||
    lower.includes("cursor")
  );
}

export function isLlmUses(uses: string): boolean {
  return isClassifiedLlmUses(uses) || isUnclassifiedLlmUses(uses);
}

function permissionsAllowReadOnly(perms: Map<string, string>): boolean {
  for (const [, value] of perms) {
    const normalized = value.replace(/['"]/g, "");
    if (normalized !== "read" && normalized !== "none") {
      return false;
    }
  }
  return true;
}

function stepIsCheckout(step: ParsedStep): boolean {
  return step.uses !== null && step.uses.split("@")[0] === "actions/checkout";
}

function extractSecrets(text: string): string[] {
  const names: string[] = [];
  const re = /secrets\.([A-Z0-9_]+)/g;
  let match: RegExpExecArray | null = re.exec(text);
  while (match !== null) {
    names.push(match[1] ?? "");
    match = re.exec(text);
  }
  return names;
}

function runUsesRepoControlledCode(run: string): boolean {
  if (!REPO_RUN_PATTERNS.some((pattern) => pattern.test(run))) {
    return false;
  }
  return !REUSABLES_SCRIPT_PREFIXES.some((prefix) => run.includes(prefix));
}

function jobTimeoutMinutes(jobSlice: readonly string[]): number | null {
  for (const line of jobSlice) {
    if (line.startsWith("    timeout-minutes:")) {
      const value = line.slice("    timeout-minutes:".length).trim();
      const parsed = Number(value);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return null;
}

function jobLevelEnvBlock(jobSlice: readonly string[]): string {
  const lines: string[] = [];
  let inEnv = false;
  for (const line of jobSlice) {
    if (line.trim() === "env:") {
      inEnv = true;
      continue;
    }
    if (inEnv) {
      if (line.startsWith("      ")) {
        lines.push(line);
        continue;
      }
      break;
    }
  }
  return lines.join("\n");
}

function jobContainsLlmStep(slice: readonly string[]): boolean {
  const stepSpans = listStepSpans(slice);
  for (const stepSpan of stepSpans) {
    const step = parseStep(slice.slice(stepSpan.startLine, stepSpan.endLine));
    if (step.uses !== null && isLlmUses(step.uses)) {
      return true;
    }
  }
  return false;
}

function stepUsesLine(stepSlice: readonly string[]): string {
  return (
    stepSlice.find((l) => {
      let t = l.trimStart();
      if (t.startsWith("- ")) {
        t = t.slice(2);
      }
      return t.startsWith("uses:");
    }) ?? ""
  );
}

function checkLlmJobPermissions(
  findings: AgentWorkflowFinding[],
  file: string,
  span: JobSpan,
  perms: Map<string, string> | null,
): void {
  if (perms === null) {
    findings.push({
      file,
      line: span.startLine,
      message: "LLM job must declare explicit permissions (read/none only)",
    });
    return;
  }
  if (perms.get("id-token")?.replace(/['"]/g, "") === "write") {
    findings.push({ file, line: span.startLine, message: "LLM job must not request id-token: write" });
  }
  if (!permissionsAllowReadOnly(perms)) {
    findings.push({
      file,
      line: span.startLine,
      message: "LLM job permissions must be read or none for every scope",
    });
  }
}

function checkLlmJobTimeout(findings: AgentWorkflowFinding[], file: string, span: JobSpan, slice: readonly string[]): void {
  const timeoutLine = slice.find((line) => line.startsWith("    timeout-minutes:")) ?? "";
  const timeoutLiteral = jobTimeoutMinutes(slice);
  if (timeoutLine.includes("${{")) {
    if (!/\|\|\s*\d+/.test(timeoutLine) && !/default:\s*\d+/.test(slice.join("\n"))) {
      findings.push({
        file,
        line: span.startLine,
        message: "LLM job timeout-minutes expression must include a numeric fallback <= 60",
      });
    }
    return;
  }
  if (timeoutLiteral === null || timeoutLiteral > 60) {
    findings.push({
      file,
      line: span.startLine,
      message: "LLM job must set timeout-minutes <= 60",
    });
  }
}

function lineInLlmStepRanges(
  relativeLine: number,
  llmStepRanges: readonly { start: number; end: number }[],
): boolean {
  return llmStepRanges.some((range) => relativeLine >= range.start && relativeLine < range.end);
}

function checkSecretAllowlist(
  findings: AgentWorkflowFinding[],
  file: string,
  span: JobSpan,
  slice: readonly string[],
  llmStepRanges: readonly { start: number; end: number }[],
): void {
  const jobText = slice.join("\n");
  for (const secretName of extractSecrets(jobText)) {
    if (!ALLOWED_LLM_SECRETS.has(secretName)) {
      findings.push({
        file,
        line: span.startLine,
        message: `secret secrets.${secretName} is not in the LLM allowlist`,
      });
      continue;
    }
    checkAllowlistedSecretLines({ findings, file, span, slice, llmStepRanges, secretName });
  }
}

type AllowlistedSecretLineContext = {
  findings: AgentWorkflowFinding[];
  file: string;
  span: JobSpan;
  slice: readonly string[];
  llmStepRanges: readonly { start: number; end: number }[];
  secretName: string;
};

function checkAllowlistedSecretLines(ctx: AllowlistedSecretLineContext): void {
  const { findings, file, span, slice, llmStepRanges, secretName } = ctx;
  const needle = `secrets.${secretName}`;
  for (let lineIndex = 0; lineIndex < slice.length; lineIndex++) {
    const line = slice[lineIndex] ?? "";
    if (!line.includes(needle)) {
      continue;
    }
    if (lineInLlmStepRanges(lineIndex, llmStepRanges)) {
      continue;
    }
    findings.push({
      file,
      line: span.startLine + lineIndex,
      message: `secrets.${secretName} must appear only in the LLM step with/env`,
    });
  }
}

function checkGithubTokenOnNonLlmSteps(
  findings: AgentWorkflowFinding[],
  file: string,
  span: JobSpan,
  slice: readonly string[],
  llmStepRanges: readonly { start: number; end: number }[],
): void {
  for (let lineIndex = 0; lineIndex < slice.length; lineIndex++) {
    const line = slice[lineIndex] ?? "";
    if (!line.includes("secrets.GITHUB_TOKEN") && !line.includes("secrets.github_token")) {
      continue;
    }
    if (lineInLlmStepRanges(lineIndex, llmStepRanges)) {
      continue;
    }
    findings.push({
      file,
      line: span.startLine + lineIndex,
      message: "secrets.GITHUB_TOKEN must not be passed to non-LLM steps",
    });
  }
}

function checkLlmJobSecretPlacement(
  findings: AgentWorkflowFinding[],
  file: string,
  span: JobSpan,
  slice: readonly string[],
  llmStepRanges: readonly { start: number; end: number }[],
): void {
  checkSecretAllowlist(findings, file, span, slice, llmStepRanges);
  checkGithubTokenOnNonLlmSteps(findings, file, span, slice, llmStepRanges);
}

type LlmStepScanContext = {
  findings: AgentWorkflowFinding[];
  file: string;
  span: JobSpan;
  stepSpan: { startLine: number; endLine: number };
  stepSlice: readonly string[];
  llmStepRanges: { start: number; end: number }[];
};

function scanLlmJobStep(ctx: LlmStepScanContext): void {
  const step = parseStep(ctx.stepSlice);
  const absoluteFirstLine = ctx.span.startLine + ctx.stepSpan.startLine;
  const usesLine = stepUsesLine(ctx.stepSlice);

  if (step.uses?.includes("create-github-app-token") === true) {
    ctx.findings.push({
      file: ctx.file,
      line: absoluteFirstLine,
      message: "LLM job must not use create-github-app-token",
    });
  }

  if (step.uses !== null && isUnclassifiedLlmUses(step.uses)) {
    ctx.findings.push({
      file: ctx.file,
      line: absoluteFirstLine,
      message: "unclassified LLM action (add deliberate support or remove the step)",
    });
    ctx.llmStepRanges.push({ start: ctx.stepSpan.startLine, end: ctx.stepSpan.endLine });
  }

  if (step.uses !== null && isClassifiedLlmUses(step.uses)) {
    ctx.llmStepRanges.push({ start: ctx.stepSpan.startLine, end: ctx.stepSpan.endLine });
    if (step.uses.includes("anthropics/claude-code-action@")) {
      ctx.findings.push(...checkClaudeStep(ctx.file, absoluteFirstLine, step, usesLine));
    }
    if (step.uses.includes("openai/codex-action@")) {
      ctx.findings.push(...checkCodexStep(ctx.file, absoluteFirstLine, step, ctx.span.id));
    }
  }

  if (stepIsCheckout(step)) {
    const persist =
      step.withEntries.get("persist-credentials") ?? step.withEntries.get("persist_credentials");
    if (persist?.replace(/['"]/g, "") !== "false") {
      ctx.findings.push({
        file: ctx.file,
        line: absoluteFirstLine,
        message: "actions/checkout in an LLM job must set persist-credentials: false",
      });
    }
  }

  if (step.run !== null && runUsesRepoControlledCode(step.run)) {
    ctx.findings.push({
      file: ctx.file,
      line: absoluteFirstLine,
      message: "LLM job must not run repository-controlled install/build commands",
    });
  }
}

export function checkLlmJob(
  file: string,
  lines: readonly string[],
  span: JobSpan,
): { findings: AgentWorkflowFinding[]; hasLlm: boolean } {
  const findings: AgentWorkflowFinding[] = [];
  const slice = jobLines(lines, span);
  if (!jobContainsLlmStep(slice)) {
    return { findings, hasLlm: false };
  }

  checkLlmJobPermissions(findings, file, span, findPermissions(slice, 4));
  checkLlmJobTimeout(findings, file, span, slice);

  if (jobLevelEnvBlock(slice).includes("secrets.")) {
    findings.push({
      file,
      line: span.startLine,
      message: "allowlisted secrets must not appear in job-level env",
    });
  }

  for (const marker of FORBIDDEN_SECRET_MARKERS) {
    if (slice.join("\n").includes(marker)) {
      findings.push({ file, line: span.startLine, message: `LLM job must not reference ${marker}` });
    }
  }

  const llmStepRanges: { start: number; end: number }[] = [];
  for (const stepSpan of listStepSpans(slice)) {
    scanLlmJobStep({
      findings,
      file,
      span,
      stepSpan,
      stepSlice: slice.slice(stepSpan.startLine, stepSpan.endLine),
      llmStepRanges,
    });
  }

  checkLlmJobSecretPlacement(findings, file, span, slice, llmStepRanges);
  return { findings, hasLlm: true };
}