/**
 * Eligibility rules for the org auto-merge reusable workflow (exported for unit tests).
 */

export const DEPENDABOT_LOGIN = "dependabot[bot]";
export const RELEASE_BOT_LOGIN = "osloer-reviewer[bot]";

/** Trusted human authors whose PRs may enter auto-merge after org review + ci-passed. */
export const TRUSTED_HUMAN_AUTHOR_LOGINS = new Set(["tn819"]);

/**
 * Qualifying approvers for trusted-human auto-merge (Greptile excluded — see consuming-workflows.md).
 */
export const QUALIFYING_APPROVER_LOGINS = new Set([RELEASE_BOT_LOGIN]);
export const RELEASE_HEAD_PREFIX = "release-please--";
export const OSLOER_REUSABLES_GROUP = "osloer-reusables";

const ELIGIBLE_DEPENDABOT_UPDATE_TYPES = new Set([
  "version-update:semver-patch",
  "version-update:semver-minor",
]);

export const RELEASE_PR_ALLOWLIST_EXACT = new Set([
  "CHANGELOG.md",
  ".release-please-manifest.json",
  "package.json",
  "package-lock.json",
  "version.txt",
]);

export function isDependabotAuthor(authorLogin: string): boolean {
  return authorLogin === DEPENDABOT_LOGIN;
}

export function isReleaseBotAuthor(authorLogin: string): boolean {
  return authorLogin === RELEASE_BOT_LOGIN;
}

export function isTrustedHumanAuthor(authorLogin: string): boolean {
  return TRUSTED_HUMAN_AUTHOR_LOGINS.has(authorLogin.trim());
}

export function dependabotUpdateEligible(
  updateType: string,
  dependencyGroup: string,
): boolean {
  const normalizedType = updateType.trim();
  if (normalizedType === "version-update:semver-major") {
    return false;
  }
  if (ELIGIBLE_DEPENDABOT_UPDATE_TYPES.has(normalizedType)) {
    return true;
  }
  if (dependencyGroup.trim().length > 0) {
    return false;
  }
  return false;
}

export interface DependabotUpdatedDependencyLike {
  dependencyName?: string;
  updateType?: string | null;
}

export type DependabotEligibilityResult =
  | { eligible: true }
  | { eligible: false; reason: string };

function readDependabotJsonField(value: object, key: string): unknown {
  if (!Object.hasOwn(value, key)) {
    return undefined;
  }
  return Reflect.get(value, key);
}

function isDependabotUpdatedDependencyLike(
  value: unknown,
): value is DependabotUpdatedDependencyLike {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const dependencyName = readDependabotJsonField(value, "dependencyName");
  if (dependencyName !== undefined && typeof dependencyName !== "string") {
    return false;
  }
  const updateType = readDependabotJsonField(value, "updateType");
  if (updateType !== undefined && updateType !== null && typeof updateType !== "string") {
    return false;
  }
  return true;
}

export function parseDependabotUpdatedDependenciesJson(
  raw: string,
): DependabotUpdatedDependencyLike[] | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) {
      return null;
    }
    const dependencies: DependabotUpdatedDependencyLike[] = [];
    for (const item of parsed) {
      if (!isDependabotUpdatedDependencyLike(item)) {
        return null;
      }
      dependencies.push(item);
    }
    return dependencies;
  } catch {
    return null;
  }
}

function dependabotDependencyLabel(dep: DependabotUpdatedDependencyLike): string {
  const raw = dep.dependencyName;
  if (typeof raw === "string") {
    const name = raw.trim();
    if (name.length > 0) {
      return name;
    }
  }
  return "(unknown dependency)";
}

function normalizeDependabotUpdateType(updateType: string | null | undefined): string {
  if (typeof updateType === "string") {
    return updateType.trim();
  }
  return "";
}

export function dependabotGroupedUpdatesEligible(
  updatedDependencies: DependabotUpdatedDependencyLike[],
): DependabotEligibilityResult {
  if (updatedDependencies.length === 0) {
    return {
      eligible: false,
      reason:
        "Dependabot grouped PR has no entries in updated-dependencies-json; not patch/minor auto-merge eligible.",
    };
  }
  for (const dep of updatedDependencies) {
    const updateType = normalizeDependabotUpdateType(dep.updateType);
    if (!dependabotUpdateEligible(updateType, "")) {
      const label = dependabotDependencyLabel(dep);
      return {
        eligible: false,
        reason: `Dependabot dependency ${JSON.stringify(label)} has update type ${JSON.stringify(updateType)} which is not patch/minor auto-merge eligible.`,
      };
    }
  }
  return { eligible: true };
}

/**
 * Dependabot eligibility from fetch-metadata outputs. When top-level update-type is empty
 * (typical for grouped PRs), every entry in updated-dependencies-json must be patch or minor.
 */
export function evaluateDependabotUpdateEligibility(
  updateType: string,
  dependencyGroup: string,
  updatedDependenciesJson: string,
): DependabotEligibilityResult {
  const normalizedType = updateType.trim();
  if (normalizedType.length > 0) {
    if (dependabotUpdateEligible(normalizedType, dependencyGroup)) {
      return { eligible: true };
    }
    return {
      eligible: false,
      reason: `Dependabot PR update type ${JSON.stringify(normalizedType)} is not patch/minor auto-merge eligible.`,
    };
  }
  const parsed = parseDependabotUpdatedDependenciesJson(updatedDependenciesJson);
  if (parsed === null) {
    return {
      eligible: false,
      reason:
        "Dependabot PR update type is empty and updated-dependencies-json is missing or malformed; not patch/minor auto-merge eligible.",
    };
  }
  return dependabotGroupedUpdatesEligible(parsed);
}

export function releaseHeadRefEligible(headRef: string): boolean {
  return headRef.startsWith(RELEASE_HEAD_PREFIX);
}

export function changelogPathAllowed(filename: string): boolean {
  if (filename === "CHANGELOG.md") {
    return true;
  }
  if (!filename.endsWith("/CHANGELOG.md")) {
    return false;
  }
  return filename.includes("/");
}

export function releasePrFilenameAllowed(filename: string): boolean {
  if (RELEASE_PR_ALLOWLIST_EXACT.has(filename)) {
    return true;
  }
  return changelogPathAllowed(filename);
}

function isVersionOnlyDiffLine(line: string): boolean {
  if (!line.startsWith("+") && !line.startsWith("-")) {
    return false;
  }
  const trimmed = line.slice(1).trim();
  if (!trimmed.startsWith('"version"')) {
    return false;
  }
  const colonPos = trimmed.indexOf(":");
  if (colonPos < 0) {
    return false;
  }
  const valuePart = trimmed.slice(colonPos + 1).trim();
  return valuePart.startsWith('"') && valuePart.indexOf('"', 1) > 0;
}

/**
 * True when a unified diff patch (if present) only adds/removes version field lines.
 */
export function patchTouchesOnlyVersionField(patch: string | undefined): boolean {
  if (patch === undefined || patch.trim().length === 0) {
    return true;
  }
  const lines = patch.split("\n");
  for (const line of lines) {
    if (line.startsWith("@@") || line.startsWith("---") || line.startsWith("+++")) {
      continue;
    }
    if (line.startsWith(" ") || line.length === 0) {
      continue;
    }
    if (line.startsWith("+") || line.startsWith("-")) {
      if (!isVersionOnlyDiffLine(line)) {
        return false;
      }
    }
  }
  return true;
}

export interface PullRequestFileLike {
  filename: string;
  patch?: string;
}

export function releasePrFilesEligible(files: PullRequestFileLike[]): boolean {
  if (files.length === 0) {
    return false;
  }
  for (const file of files) {
    const name = file.filename.trim();
    if (!releasePrFilenameAllowed(name)) {
      return false;
    }
    if (name === "package.json" || name === "package-lock.json") {
      if (!patchTouchesOnlyVersionField(file.patch)) {
        return false;
      }
    }
  }
  return true;
}