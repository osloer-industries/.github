---
adr: "0001"
title: Exact dependency versions in package manifests
status: accepted
created: 2026-12-30
updated: 2026-12-30
changelog:
  - date: 2026-12-30
    summary: Accepted org standard for exact install pins and frozen lockfile CI.
---

# ADR 0001: Exact dependency versions in package manifests

## Status

Accepted

## Context

Thomas requested an org-wide rule that every installable dependency pin be an exact version, with no
semver ranges in manifests. Ranges make local and CI installs depend on resolver timing, inflate
review noise when lockfiles change independently, and weaken supply-chain reproducibility.

Fleet repositories already install with frozen lockfiles (`npm ci`, `bun install --frozen-lockfile`)
via org reusables; manifests should match that posture so Dependabot and human edits stay reviewable.

## Decision

- **`dependencies`, `devDependencies`, `optionalDependencies`, and `overrides`** in every tracked
  `package.json` (excluding `node_modules`) must use exact version specifiers — no `^`, `~`, `>=`,
  `*`, `x`, or other range forms.
- **`engines`, `devEngines`, and `peerDependencies` may keep ranges**; they express compatibility
  bands, not the versions CI installs.
- **npm** repositories set `save-exact=true` in the repository root `.npmrc`.
- **bun** repositories set `[install] exact = true` in the repository root `bunfig.toml`.
- **CI** continues to install only with frozen lockfiles (`npm ci` / `bun install --frozen-lockfile`).
- When converting an existing repository, pin to the versions already resolved in its lockfile so
  runtime behaviour does not change.
- Dependabot cooldown and grouping policies stay unchanged.

The reusable **node-npm-quality** workflow runs
[check-exact-dependencies.ts](../../.github/scripts/check-exact-dependencies.ts) before install.

## Consequences

- Consumers must add `.npmrc` or `bunfig.toml` and remove range specifiers when they bump their
  `osloer-industries/.github` reusables pin.
- Patch and minor Dependabot PRs show one-version line changes aligned with lockfile updates.
- Majors and pre-1.0 breaking changes remain human-reviewed per existing auto-merge policy.

## Alternatives considered

- **Lockfile-only policy** (allow ranges in `package.json`): rejected because manifests would lie
  about the pinned graph and obscure review.
- **npm `overrides` only**: rejected; all install fields need the same rule.