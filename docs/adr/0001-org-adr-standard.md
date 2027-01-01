---
adr: "0001"
title: One ADR standard for every repository
status: accepted
created: 2026-12-27
updated: 2026-12-27
changelog:
  - date: 2026-12-27
    summary: Accepted org ADR standard with folder and provider rules.
---

# ADR 0001: One ADR standard for every repository

## Status

Accepted

## Context

Four repositories keep decision records in three different formats. One of them has two records with the same number
and an index that omits four files. External providers such as analytics, email and databases were often in use
with no record of why they were chosen. The org agent rules and `adr-lint.yml` already define the content of a
single record, but not the folder around it.

## Decision

- [README.md](README.md) in this folder is the standard for every osloer-industries repository. Other repositories
  link to it instead of copying it.
- `check-adrs.ts`, run by the reusable `adr-lint.yml`, enforces the parts a script can check: required files,
  file names, unique numbers, a complete index, frontmatter, sections and the replacement of superseded records.
- Choosing, replacing or dropping an external provider needs an ADR in the repository that uses it. Providers shared
  by the whole org are recorded here.
- Every edit to an ADR adds a changelog entry. Pull requests fail when an ADR changed without one.
- A decision made before this standard is backfilled honestly. When nobody wrote the reason down, the record says so
  and stays `proposed` until the owner confirms it.

## Consequences

- Repositories with an ADR folder must migrate before they call `adr-lint.yml`.
- Repository-local copies of the checker can be removed once the reusable workflow is wired in.
- Even a typo fix in an ADR needs a changelog entry.
- Wiring in the shared check resolves expat-finance-hub issue 144.

## Alternatives considered

- **One central register of all providers:** rejected. It would drift from the code that uses each provider, and this
  repository is public while some consumers are private.
- **A copy of the standard in each repository:** rejected. The copies are what drifted.
- **Written guidance without a check:** rejected. The duplicate number and the incomplete index went unnoticed.
