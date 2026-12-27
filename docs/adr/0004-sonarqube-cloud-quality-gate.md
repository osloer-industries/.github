---
adr: "0004"
title: SonarQube Cloud as the hosted quality gate
status: accepted
created: 2026-12-27
updated: 2026-12-27
changelog:
  - date: 2026-12-27
    summary: Backfilled with the reason the owner gave.
---

# ADR 0004: SonarQube Cloud as the hosted quality gate

## Status

Accepted

## Context

SonarQube Cloud (SonarCloud) already analyses the org's repositories, and a zero-open-issues job feeds `ci-passed`.
The template's tooling record, ADR 0009, describes how it is wired, but no document said why this service was chosen over
others.

## Decision

Keep SonarQube Cloud as the hosted quality gate.

- **Used for:** issues, duplication and coverage on pull requests.
- **Data:** source code and coverage reports, including those of private repositories.
- **Exit:** remove the two reusable workflows. SonarJS rules also run locally through `eslint-plugin-sonarjs`.

**Why:** The owner confirmed it on 2026-12-27: it works well with AI tools and is established in its field.
This is an early choice, and the owner is open to alternatives.

## Consequences

- Pull requests depend on an external service being available.
- Plan, cost and data region are not recorded yet.

## Alternatives considered

None were compared when it was adopted. CodeQL runs alongside it for security analysis and does not replace it.
