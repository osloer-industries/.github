#!/usr/bin/env node
/**
 * Fleet gate: exact install pins and package-manager save settings (ADR 0001).
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { parsePackageManager, type PackageManager } from "../actions/package-manager/package-manager.ts";

const GIT = process.env.EXACT_DEPS_GIT_PATH ?? "git";
const DEP_FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "overrides"] as const;
const EXACT_SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z][\w.-]*)?(\+[0-9A-Za-z][\w.-]*)?$/u;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function plainVersionIsExact(raw: string): boolean {
  if (/^[\^~<>=]/u.test(raw) || raw.includes("||") || raw.includes("*")) {
    return false;
  }
  if (/\.x$/iu.test(raw) || raw.endsWith(".x")) {
    return false;
  }
  return EXACT_SEMVER.test(raw);
}

function nonRegistrySpecifierIsExact(raw: string): boolean {
  if (raw.startsWith("workspace:") || raw.startsWith("catalog:")) {
    const tail = raw.slice(raw.indexOf(":") + 1).trim();
    return tail.length === 0 || plainVersionIsExact(tail);
  }
  return true;
}

/** Exported for unit tests. */
export function isExactInstallSpecifier(specifier: string): boolean {
  const raw = specifier.trim();
  if (raw.length === 0 || raw === "*" || raw.toLowerCase() === "latest") {
    return false;
  }
  if (raw.startsWith("npm:")) {
    const rest = raw.slice(4);
    const at = rest.lastIndexOf("@");
    return at >= 1 && isExactInstallSpecifier(rest.slice(at + 1));
  }
  if (
    raw.startsWith("file:") ||
    raw.startsWith("link:") ||
    raw.startsWith("git") ||
    raw.startsWith("http:") ||
    raw.startsWith("https:") ||
    raw.startsWith("github:") ||
    raw.startsWith("workspace:") ||
    raw.startsWith("catalog:")
  ) {
    return nonRegistrySpecifierIsExact(raw);
  }
  return plainVersionIsExact(raw);
}

function trackedPackageJsonFiles(repoRoot: string): string[] {
  const listed = execFileSync(GIT, ["ls-files"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  return listed
    .split("\n")
    .map((line) => line.trim())
    .filter(
      (line) => line.length > 0 && basename(line) === "package.json" && !line.includes("node_modules/"),
    )
    .map((rel) => join(repoRoot, rel));
}

function npmrcHasSaveExact(root: string): boolean {
  const npmrc = join(root, ".npmrc");
  if (!existsSync(npmrc)) {
    return false;
  }
  for (const line of readFileSync(npmrc, "utf8").split("\n")) {
    if (/^save-exact\s*=\s*true\s*$/iu.test(line.trim())) {
      return true;
    }
  }
  return false;
}

function bunfigHasInstallExact(root: string): boolean {
  const bunfig = join(root, "bunfig.toml");
  if (!existsSync(bunfig)) {
    return false;
  }
  let inInstall = false;
  for (const line of readFileSync(bunfig, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "[install]") {
      inInstall = true;
      continue;
    }
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      inInstall = false;
      continue;
    }
    if (inInstall && /^exact\s*=\s*true\s*$/iu.test(trimmed)) {
      return true;
    }
  }
  return false;
}

function configOk(pm: PackageManager, ...roots: string[]): boolean {
  for (const root of roots) {
    if (pm === "npm" ? npmrcHasSaveExact(root) : bunfigHasInstallExact(root)) {
      return true;
    }
  }
  return false;
}

function pathInsideRoot(repoRoot: string, targetPath: string): boolean {
  const rel = relative(resolve(repoRoot), resolve(targetPath));
  return rel.length === 0 || (!rel.startsWith("..") && !rel.includes("../"));
}

function dependencyFieldErrors(rel: string, manifest: Record<string, unknown>): string[] {
  const errors: string[] = [];
  for (const field of DEP_FIELDS) {
    const block = manifest[field];
    if (!isRecord(block)) {
      continue;
    }
    for (const [name, value] of Object.entries(block)) {
      if (typeof value !== "string" || isExactInstallSpecifier(value)) {
        continue;
      }
      errors.push(`${rel}: ${field}.${name} must be an exact version (got ${JSON.stringify(value)})`);
    }
  }
  return errors;
}

function packageJsonErrors(root: string, file: string): string[] {
  const rel = relative(root, file).replaceAll("\\", "/");
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!isRecord(parsed)) {
      return [`${rel}: package.json must be a JSON object`];
    }
    return dependencyFieldErrors(rel, parsed);
  } catch {
    return [`${rel}: invalid JSON`];
  }
}

function configErrors(
  root: string,
  pm: PackageManager,
  projectRoot: string,
  hasManifests: boolean,
): string[] {
  if (!hasManifests) {
    return [];
  }
  const alt = projectRoot.trim().length > 0 ? resolve(root, projectRoot) : null;
  const configLabel = pm === "npm" ? ".npmrc (save-exact=true)" : "bunfig.toml ([install] exact = true)";
  if (configOk(pm, root, ...(alt ? [alt] : []))) {
    return [];
  }
  return [`missing ${configLabel} at repository root (see docs/adr/0001-exact-dependency-versions.md)`];
}

export function checkExactDependencies(
  repoRoot: string,
  pm: PackageManager,
  projectRoot = "",
): string[] {
  const root = resolve(repoRoot);
  const manifestPaths = trackedPackageJsonFiles(root);
  const errors = manifestPaths.flatMap((file) => packageJsonErrors(root, file));
  return [...errors, ...configErrors(root, pm, projectRoot, manifestPaths.length > 0)];
}

function repoRootForCli(moduleUrl: string): string {
  const fromEnv = (process.env.REPO_ROOT ?? "").trim();
  if (fromEnv.length > 0) {
    return resolve(fromEnv);
  }
  const moduleRoot = resolve(dirname(fileURLToPath(moduleUrl)), "..", "..");
  const cwd = process.cwd();
  const vendored = basename(moduleRoot);
  return vendored === "reusables-pm" || vendored === "reusables" ? resolve(cwd) : moduleRoot;
}

function main(): number {
  const pm = parsePackageManager(process.env.PACKAGE_MANAGER);
  const projectRoot = (process.env.PROJECT_ROOT ?? "").trim();
  const repoRoot = repoRootForCli(import.meta.url);
  if (projectRoot.length > 0 && !pathInsideRoot(repoRoot, resolve(repoRoot, projectRoot))) {
    console.error("::error::PROJECT_ROOT must stay inside the repository.");
    return 1;
  }

  const errors = checkExactDependencies(repoRoot, pm, projectRoot);
  if (errors.length > 0) {
    for (const line of errors) {
      console.error(`::error::${line}`);
    }
    return 1;
  }
  process.stdout.write(`Exact dependency versions OK (${pm}).\n`);
  return 0;
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href) {
  process.exit(main());
}