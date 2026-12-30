#!/usr/bin/env node
/**
 * Fleet gate: exact versions in install dependency fields and package-manager save settings.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { parsePackageManager, type PackageManager } from "../actions/package-manager/package-manager.ts";

const GIT_EXECUTABLE = process.env.EXACT_DEPS_GIT_PATH ?? "git";

const INSTALL_DEP_FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "overrides",
] as const;

export interface ExactDepsViolation {
  path: string;
  message: string;
}

function gitLsFiles(repoRoot: string): string[] {
  const output = execFileSync(GIT_EXECUTABLE, ["ls-files", "-z"], {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  return output
    .split("\0")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function isUnderNodeModules(relativePath: string): boolean {
  const normalized = relativePath.replaceAll("\\", "/");
  return (
    normalized.includes("/node_modules/") || normalized.startsWith("node_modules/")
  );
}

export function listPackageJsonPaths(repoRoot: string, trackedPaths?: readonly string[]): string[] {
  const paths = trackedPaths ?? gitLsFiles(repoRoot);
  return paths
    .filter((entry) => basename(entry) === "package.json")
    .filter((entry) => !isUnderNodeModules(entry))
    .map((entry) => join(repoRoot, entry));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) {
    return null;
  }
  return parsed;
}

function depRecord(value: unknown): Record<string, string> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") {
      out[key] = entry;
    }
  }
  return out;
}

/** True when the specifier looks like a semver range rather than an exact pin. */
export function specifierLooksLikeRange(specifier: string): boolean {
  const value = specifier.trim();
  if (value.length === 0) {
    return true;
  }
  const lowered = value.toLowerCase();
  if (lowered === "latest" || lowered === "*") {
    return true;
  }
  if (/^(?:\^|~|>=|<=|>|<)/u.test(value)) {
    return true;
  }
  if (value.includes("||")) {
    return true;
  }
  if (/\s+-\s+/u.test(value)) {
    return true;
  }
  if (value.includes("*")) {
    return true;
  }
  if (/\.x(?:\.|$)/iu.test(value)) {
    return true;
  }
  if (/\bx(?:\.|$)/iu.test(value)) {
    return true;
  }
  return false;
}

function versionSuffixFromAlias(specifier: string): string {
  const at = specifier.lastIndexOf("@");
  if (at <= 0) {
    return specifier;
  }
  const head = specifier.slice(0, at);
  if (
    head.startsWith("npm:") ||
    head.startsWith("file:") ||
    head.startsWith("link:") ||
    head.startsWith("workspace:") ||
    head.startsWith("catalog:") ||
    head.startsWith("git") ||
    head.startsWith("http:") ||
    head.startsWith("https:")
  ) {
    return specifier.slice(at + 1);
  }
  return specifier;
}

export function dependencySpecifierHasRange(specifier: string): boolean {
  const versionPart = versionSuffixFromAlias(specifier).trim();
  if (
    versionPart.startsWith("file:") ||
    versionPart.startsWith("link:") ||
    versionPart.startsWith("git") ||
    versionPart.startsWith("http:") ||
    versionPart.startsWith("https:") ||
    versionPart.startsWith("github:")
  ) {
    return false;
  }
  if (versionPart.startsWith("workspace:")) {
    const ws = versionPart.slice("workspace:".length).trim();
    if (ws.length === 0) {
      return false;
    }
    return specifierLooksLikeRange(ws);
  }
  if (versionPart.startsWith("catalog:")) {
    const catalog = versionPart.slice("catalog:".length).trim();
    if (catalog.length === 0) {
      return false;
    }
    return specifierLooksLikeRange(catalog);
  }
  return specifierLooksLikeRange(versionPart);
}

export function readNpmSaveExact(repoRoot: string): boolean {
  const npmrcPath = join(repoRoot, ".npmrc");
  if (!existsSync(npmrcPath)) {
    return false;
  }
  const text = readFileSync(npmrcPath, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#") || trimmed.startsWith(";")) {
      continue;
    }
    const match = /^save-exact\s*=\s*true\s*$/iu.exec(trimmed);
    if (match) {
      return true;
    }
  }
  return false;
}

export function readBunInstallExact(repoRoot: string): boolean {
  const bunfigPath = join(repoRoot, "bunfig.toml");
  if (!existsSync(bunfigPath)) {
    return false;
  }
  const text = readFileSync(bunfigPath, "utf8");
  let inInstall = false;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      continue;
    }
    const section = /^\[([^\]]+)\]\s*$/u.exec(trimmed);
    if (section) {
      inInstall = section[1]?.trim().toLowerCase() === "install";
      continue;
    }
    if (!inInstall) {
      continue;
    }
    const kv = /^exact\s*=\s*true\s*$/iu.exec(trimmed);
    if (kv) {
      return true;
    }
  }
  return false;
}

export interface CheckExactDependenciesOptions {
  repoRoot: string;
  packageManager: PackageManager;
  trackedPaths?: readonly string[];
}

export function checkExactDependencies(
  options: CheckExactDependenciesOptions,
): ExactDepsViolation[] {
  const repoRoot = resolve(options.repoRoot);
  const violations: ExactDepsViolation[] = [];
  const packageJsonPaths = listPackageJsonPaths(repoRoot, options.trackedPaths);

  for (const absolutePath of packageJsonPaths) {
    const rel = relative(repoRoot, absolutePath).replaceAll("\\", "/");
    const raw = readFileSync(absolutePath, "utf8");
    const manifest = parseJsonObject(raw);
    if (!manifest) {
      violations.push({
        path: rel,
        message: "package.json must be valid JSON object",
      });
      continue;
    }
    for (const field of INSTALL_DEP_FIELDS) {
      const block = depRecord(manifest[field]);
      if (!block) {
        continue;
      }
      for (const [name, specifier] of Object.entries(block)) {
        if (dependencySpecifierHasRange(specifier)) {
          violations.push({
            path: rel,
            message:
              `${field}["${name}"] must be an exact version (got ${JSON.stringify(specifier)}); ` +
              "ranges (^ ~ >= * x …) are not allowed. See docs/adr/0001-exact-dependency-versions.md.",
          });
        }
      }
    }
  }

  if (packageJsonPaths.length > 0) {
    const configRoot = repoRoot;
    if (options.packageManager === "npm" && !readNpmSaveExact(configRoot)) {
      violations.push({
        path: ".npmrc",
        message:
          'npm repos must set save-exact=true in repository root .npmrc (org standard ADR 0001).',
      });
    }
    if (options.packageManager === "bun" && !readBunInstallExact(configRoot)) {
      violations.push({
        path: "bunfig.toml",
        message:
          "bun repos must set [install] exact = true in repository root bunfig.toml (org standard ADR 0001).",
      });
    }
  }

  return violations;
}

export function formatExactDepsViolations(violations: readonly ExactDepsViolation[]): string {
  return violations
    .map((entry) => `${entry.path}: ${entry.message}`)
    .join("\n");
}

export function assertExactDependencies(options: CheckExactDependenciesOptions): void {
  const violations = checkExactDependencies(options);
  if (violations.length === 0) {
    return;
  }
  const detail = formatExactDepsViolations(violations);
  throw new Error(`Exact dependency version gate failed:\n${detail}`);
}

export function resolveCheckRepoRoot(moduleUrl: string, cwd: string): string {
  const fromEnv = (process.env.REPO_ROOT ?? "").trim();
  if (fromEnv.length > 0) {
    return resolve(fromEnv);
  }
  const fromArgv = process.argv[2]?.trim();
  if (fromArgv && fromArgv.length > 0) {
    return resolve(fromArgv);
  }
  const moduleRoot = resolve(dirname(fileURLToPath(moduleUrl)), "..", "..");
  const vendoredRoot = basename(moduleRoot);
  if (vendoredRoot === "reusables-pm" || vendoredRoot === "reusables") {
    return resolve(cwd);
  }
  return moduleRoot;
}

export function runExactDependenciesCliEntry(moduleUrl: string): number {
  const repoRoot = resolveCheckRepoRoot(moduleUrl, process.cwd());
  const pm = parsePackageManager(process.env.PACKAGE_MANAGER);
  const projectRootRaw = (process.env.PROJECT_ROOT ?? "").trim();

  if (projectRootRaw.length > 0) {
    const scanRoot = resolve(repoRoot, projectRootRaw);
    if (!scanRoot.startsWith(repoRoot)) {
      console.error("::error::PROJECT_ROOT must stay inside the repository.");
      return 1;
    }
  }

  try {
    assertExactDependencies({
      repoRoot,
      packageManager: pm,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    for (const line of message.split("\n")) {
      if (line.trim().length > 0) {
        console.error(`::error::${line}`);
      }
    }
    return 1;
  }

  const scope =
    projectRootRaw.length > 0
      ? `project-root ${projectRootRaw}`
      : `repo ${relative(process.cwd(), repoRoot) || "."}`;
  process.stdout.write(`Exact dependency versions OK (${pm}, ${scope}).\n`);
  return 0;
}

export function isDirectExecution(moduleUrl: string, argvEntry: string | undefined): boolean {
  if (argvEntry === undefined) {
    return false;
  }
  return moduleUrl === pathToFileURL(resolve(argvEntry)).href;
}

if (isDirectExecution(import.meta.url, process.argv[1])) {
  process.exit(runExactDependenciesCliEntry(import.meta.url));
}