---
adr: "0002"
title: Langfuse Cloud EU for evals and LLM tracing
status: accepted
created: 2026-11-15
updated: 2026-12-27
changelog:
  - date: 2026-11-15
    summary: Decided while planning the eval issues.
  - date: 2026-12-27
    summary: Recorded as an ADR.
---

# ADR 0002: Langfuse Cloud EU for evals and LLM tracing

## Status

Accepted

## Context

Several repositories need a history of eval results and run-to-run comparison. Planning settled on one tool for all of
them on 2026-11-15 ([template issue 137](https://github.com/osloer-industries/typescript-node-template/issues/137),
[vakt issue 150](https://github.com/osloer-industries/vakt/issues/150)).

## Decision

Use Langfuse for eval reporting and LLM tracing, on Langfuse Cloud in the EU region.

- **Data:** synthetic eval cases and results only. No customer or personal finance data.
- **Off by default:** a repository reports only when its enabling variable is set and its keys exist.
- **Never a gate:** deterministic evals decide whether CI passes. Langfuse receives their results.
- **Exit:** eval cases and graders live in the repositories, so another reporting tool can read the same results.

## Consequences

- One place to compare eval runs across repositories.
- Sending anything other than synthetic data needs a new decision.
- Implementation is still open in the linked issues.

## Alternatives considered

- **promptfoo:** rejected. Issue 137 records that it is centred on YAML configuration and was acquired by OpenAI.
- **Self-hosted Langfuse:** not evaluated in the recorded discussion.
