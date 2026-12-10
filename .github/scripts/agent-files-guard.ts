/**
 * Reject tracked agent session state and per-tool instruction/config files (ADR 0010).
 * Canonical deny list for the org reusable agent-files-guard.yml.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const AGENT_FILES_ADR_REFERENCE =
  "osloer-industries/typescript-node-template docs/adr/0010-agent-and-local-files-not-committed.md";

export const DEFAULT_ALLOW_FILE = ".github/agent-files.allow";

/** Git pathspec globs for tracked paths that must not be committed. */
export const AGENT_FILES_DENY_GLOBS = [
  "**/.omo/**",
  "**/.codegraph",
  "**/.codegraph/**",
  "**/.claude/**",
  "**/.cursor/**",
  "**/.codex/**",
  "**/.gemini/**",
  "**/.agents/**",
  "**/.windsurf/**",
  "**/.continue/**",
  "**/.serena/**",
  "**/.roo/**",
  "**/.cline/**",
  "**/.kiro/**",
  "**/.junie/**",
  "**/.opencode/**",
  "**/.goose/**",
  "**/.aider*",
  "**/CLAUDE.md",
  "**/CLAUDE.local.md",
  "**/GEMINI.md",
  "**/AGENTS.override.md",
  "**/.cursorrules",
  "**/.windsurfrules",
  "**/.clinerules",
  "**/.mcp.json",
  "**/*.local.md",
  "**/.agent-stop-rounds-*",
] as const;

/** Cross-tool standard paths allowed without repo opt-in (15 Nov 2026). */
export const AGENT_FILES_BUILTIN_ALLOW_GLOBS = ["**/.agents/skills/**"] as const;

export interface AllowFileLineIssue {
  lineNumber: number;
  pattern: string;
  message: string;
}

export interface AgentFilesGuardResult {
  trackedViolations: string[];
  allowFileIssues: AllowFileLineIssue[];
}

function gitExecutable(): string {
  return process.env.AGENT_FILES_GIT_PATH ?? "git";
}

export function stripInlineComment(line: string): string {
  const hash = line.indexOf("#");
  return hash >= 0 ? line.slice(0, hash) : line;
}

export function trimPattern(line: string): string {
  return stripInlineComment(line).trim();
}

const ALLOW_REASON_MARKER = "# reason:";

/** @returns issue message when the line is a non-comment opt-in with an invalid reason clause. */
export function allowLineReasonIssue(line: string): string | null {
  const pattern = trimPattern(line);
  if (pattern.length === 0) {
    return null;
  }
  const reasonIndex = line.indexOf(ALLOW_REASON_MARKER);
  if (reasonIndex < 0) {
    return `Opt-in '${pattern}' has no '# reason: ...' comment.`;
  }
  const reasonText = line.slice(reasonIndex + ALLOW_REASON_MARKER.length).trim();
  if (reasonText.length === 0) {
    return `Opt-in '${pattern}' has an empty '# reason:' comment; add a non-empty explanation.`;
  }
  return null;
}

export function parseAllowFileLines(content: string): {
  excludeGlobs: string[];
  issues: AllowFileLineIssue[];
} {
  const excludeGlobs: string[] = [];
  const issues: AllowFileLineIssue[] = [];
  const lines = content.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    const lineNumber = index + 1;
    const pattern = trimPattern(line);
    if (pattern.length === 0) {
      continue;
    }
    const reasonIssue = allowLineReasonIssue(line);
    if (reasonIssue !== null) {
      issues.push({
        lineNumber,
        pattern,
        message: reasonIssue,
      });
      continue;
    }
    excludeGlobs.push(pattern);
  }
  return { excludeGlobs, issues };
}

export function loadAllowFileExcludes(
  repoRoot: string,
  allowRelativePath: string,
): { excludeGlobs: string[]; issues: AllowFileLineIssue[] } {
  const allowPath = join(repoRoot, allowRelativePath);
  if (!existsSync(allowPath)) {
    return { excludeGlobs: [], issues: [] };
  }
  const content = readFileSync(allowPath, "utf8");
  return parseAllowFileLines(content);
}

export function buildGitLsFilesPathspecs(
  denyGlobs: readonly string[],
  excludeGlobs: readonly string[],
): string[] {
  const specs: string[] = [];
  for (const pattern of denyGlobs) {
    specs.push(`:(glob)${pattern}`);
  }
  for (const pattern of excludeGlobs) {
    specs.push(`:(exclude,glob)${pattern}`);
  }
  return specs;
}

export function listGitTrackedPathsWithPathspecs(
  repoRoot: string,
  pathspecs: readonly string[],
): string[] {
  if (pathspecs.length === 0) {
    return [];
  }
  const output = execFileSync(gitExecutable(), ["ls-files", "--", ...pathspecs], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function evaluateAgentFilesGuard(
  repoRoot: string,
  allowRelativePath: string = DEFAULT_ALLOW_FILE,
  denyGlobs: readonly string[] = AGENT_FILES_DENY_GLOBS,
  builtinAllowGlobs: readonly string[] = AGENT_FILES_BUILTIN_ALLOW_GLOBS,
): AgentFilesGuardResult {
  const { excludeGlobs: optInGlobs, issues } = loadAllowFileExcludes(repoRoot, allowRelativePath);
  const excludeGlobs = [...builtinAllowGlobs, ...optInGlobs];
  const pathspecs = buildGitLsFilesPathspecs(denyGlobs, excludeGlobs);
  const trackedViolations = listGitTrackedPathsWithPathspecs(repoRoot, pathspecs);
  return { trackedViolations, allowFileIssues: issues };
}

export function formatTrackedViolationAnnotation(filePath: string, allowRelativePath: string): string {
  return (
    `Agent/local working file is tracked. Remove it (git rm --cached '${filePath}') and keep it ` +
    `ignored, or opt it in via ${allowRelativePath} with '# reason: ...'.`
  );
}

export function reportAgentFilesGuard(result: AgentFilesGuardResult, allowRelativePath: string): void {
  for (const issue of result.allowFileIssues) {
    process.stdout.write(
      `::error file=${allowRelativePath},line=${issue.lineNumber}::${issue.message}\n`,
    );
  }
  for (const filePath of result.trackedViolations) {
    process.stdout.write(
      `::error file=${filePath}::${formatTrackedViolationAnnotation(filePath, allowRelativePath)}\n`,
    );
  }
  if (result.trackedViolations.length > 0) {
    process.stderr.write(
      `${result.trackedViolations.length} agent/local file(s) tracked; see annotations.\n`,
    );
  }
}

export function assertNoTrackedAgentFiles(
  repoRoot: string,
  allowRelativePath: string = DEFAULT_ALLOW_FILE,
): void {
  const result = evaluateAgentFilesGuard(repoRoot, allowRelativePath);
  if (result.trackedViolations.length === 0 && result.allowFileIssues.length === 0) {
    return;
  }
  reportAgentFilesGuard(result, allowRelativePath);
  throw new Error(
    `Tracked agent/local working files or invalid ${allowRelativePath} (${AGENT_FILES_ADR_REFERENCE}).`,
  );
}

function repoRootFromModuleUrl(moduleUrl: string): string {
  const fromEnv = process.env.AGENT_FILES_REPO_ROOT?.trim();
  if (fromEnv && fromEnv.length > 0) {
    return resolve(fromEnv);
  }
  return resolve(dirname(fileURLToPath(moduleUrl)), "..", "..");
}

function allowFileFromEnv(): string {
  const fromEnv = process.env.AGENT_FILES_ALLOW_FILE?.trim();
  return fromEnv && fromEnv.length > 0 ? fromEnv : DEFAULT_ALLOW_FILE;
}

export function runAgentFilesGuardCli(moduleUrl: string = import.meta.url): void {
  const repoRoot = repoRootFromModuleUrl(moduleUrl);
  const allowRelativePath = allowFileFromEnv();
  assertNoTrackedAgentFiles(repoRoot, allowRelativePath);
  process.stdout.write("No agent/local working files tracked.\n");
}

export function isDirectExecution(moduleUrl: string, argvEntry: string | undefined): boolean {
  if (argvEntry === undefined) return false;
  return moduleUrl === pathToFileURL(resolve(argvEntry)).href;
}

/** @returns process exit code (0 success, 1 failure). */
export function runAgentFilesGuardCliEntry(moduleUrl: string): number {
  try {
    runAgentFilesGuardCli(moduleUrl);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    return 1;
  }
}

if (isDirectExecution(import.meta.url, process.argv[1])) {
  process.exitCode = runAgentFilesGuardCliEntry(import.meta.url);
}