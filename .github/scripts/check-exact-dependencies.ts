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
const EXACT_SEMVER =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z][-0-9A-Za-z.]*)?(?:\+[0-9A-Za-z][-0-9A-Za-z.]*)?$/u;
const NON_REGISTRY =
  /^(?:file:|link:|git\+|git:\/\/|ssh:\/\/|http:|https:|github:|workspace:|catalog:)/u;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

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
  if (NON_REGISTRY.test(raw)) {
    if (raw.startsWith("workspace:") || raw.startsWith("catalog:")) {
      const tail = raw.slice(raw.indexOf(":") + 1).trim();
      return tail.length === 0 || isExactInstallSpecifier(tail);
    }
    return true;
  }
  if (/^[\^~<>=]/u.test(raw) || raw.includes("||") || raw.includes("*") || /\.x(?:\.|$)/iu.test(raw)) {
    return false;
  }
  return EXACT_SEMVER.test(raw);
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

function configOk(pm: PackageManager, ...roots: string[]): boolean {
  for (const root of roots) {
    if (pm === "npm") {
      const npmrc = join(root, ".npmrc");
      if (existsSync(npmrc) && /(?:^|\n)\s*save-exact\s*=\s*true\s*(?:\n|$)/iu.test(readFileSync(npmrc, "utf8"))) {
        return true;
      }
    } else {
      const bunfig = join(root, "bunfig.toml");
      if (
        existsSync(bunfig) &&
        /\[install\][\s\S]*?\bexact\s*=\s*true\b/iu.test(readFileSync(bunfig, "utf8"))
      ) {
        return true;
      }
    }
  }
  return false;
}

export function checkExactDependencies(
  repoRoot: string,
  pm: PackageManager,
  projectRoot = "",
): string[] {
  const root = resolve(repoRoot);
  const errors: string[] = [];
  const manifestPaths = trackedPackageJsonFiles(root);

  for (const file of manifestPaths) {
    const rel = relative(root, file).replaceAll("\\", "/");
    let manifest: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (!isRecord(parsed)) {
        errors.push(`${rel}: package.json must be a JSON object`);
        continue;
      }
      manifest = parsed;
    } catch {
      errors.push(`${rel}: invalid JSON`);
      continue;
    }
    for (const field of DEP_FIELDS) {
      const block = manifest[field];
      if (!isRecord(block)) {
        continue;
      }
      for (const [name, value] of Object.entries(block)) {
        if (typeof value !== "string") {
          continue;
        }
        if (!isExactInstallSpecifier(value)) {
          errors.push(
            `${rel}: ${field}.${name} must be an exact version (got ${JSON.stringify(value)})`,
          );
        }
      }
    }
  }

  if (manifestPaths.length > 0) {
    const alt = projectRoot.trim().length > 0 ? resolve(root, projectRoot) : null;
    const configLabel = pm === "npm" ? ".npmrc (save-exact=true)" : "bunfig.toml ([install] exact = true)";
    if (!configOk(pm, root, ...(alt ? [alt] : []))) {
      errors.push(`missing ${configLabel} at repository root (see docs/adr/0001-exact-dependency-versions.md)`);
    }
  }

  return errors;
}

function repoRootForCli(moduleUrl: string): string {
  const explicit = (process.env.REPO_ROOT ?? process.argv[2] ?? "").trim();
  if (explicit.length > 0) {
    return resolve(explicit);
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
  if (projectRoot.length > 0 && !resolve(repoRoot, projectRoot).startsWith(repoRoot)) {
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