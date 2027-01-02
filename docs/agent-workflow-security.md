# Agent workflow security contract

Workflows that run an LLM step (`anthropics/claude-code-action`, `anthropics/claude-code-base-action`,
`openai/codex-action`, or any other action whose `uses:` name contains `claude`, `codex`, `openhands`, or `cursor`
until explicitly classified) must satisfy a fail-closed contract enforced by
`.github/scripts/assert-agent-workflows.ts`.

LLM steps consume untrusted input (diffs, issue bodies, fetched pages). Prompt text is not a security boundary.
This document lists each rule, why it exists, and where it came from.

**Enforcement:** `node --experimental-strip-types .github/scripts/assert-agent-workflows.ts` in CI
(`workflow-security reusable contract` job). Unit tests live in
`.github/scripts/test-assert-agent-workflows.test.ts` with fixtures under `test-fixtures/agent-workflows/`.

## References

- [Langfuse create-repo-agent skill](https://github.com/langfuse/langfuse/tree/main/.agents/skills/create-repo-agent) —
  security standards and review checklist.
- [claude-code-action security](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md) —
  write-access checks, bot allowlists, `restrict_untrusted_prs`, base-branch restore of `.claude/` and `.mcp.json`.
- [GHSA-8q5r-mmjf-575q](https://github.com/anthropics/claude-code-action/security/advisories/GHSA-8q5r-mmjf-575q).
- [openai/codex-action action.yml](https://github.com/openai/codex-action/blob/main/action.yml) — `safety-strategy`,
  `permission-profile`, `allow-users`.
- [zizmor audits](https://docs.zizmor.sh/audits/) — dangerous triggers align with org policy (no suppressions).
- [GitHub Actions security hardening](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions).

## Workflow-level rules (files that contain at least one LLM job)

| Rule | Rationale |
| --- | --- |
| No `pull_request_target`, `workflow_run`, or `issue_comment` triggers | Matches zizmor `dangerous-triggers`; untrusted refs must not feed LLM context ([security hardening](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions)). |
| Top-level `permissions:` is `{}` or only `contents: read` | Default GITHUB_TOKEN must stay read-only for the workflow; writes belong in separate publisher jobs ([claude-code-action security](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)). |
| `concurrency:` at workflow level or on each LLM job | Prevents overlapping LLM runs racing on the same ref (Langfuse agent blueprint). |

## LLM job rules

| Rule | Rationale |
| --- | --- |
| Explicit `permissions:`; every scope `read` or `none`; no `id-token: write` | LLM jobs must not mint OIDC or hold write scopes ([claude-code-action security](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)). |
| `timeout-minutes` ≤ 60 (literal or expression with numeric fallback) | Bounds cost and blast radius of autonomous loops. |
| Every `actions/checkout` step sets `persist-credentials: false` | Prevents credential persistence on the runner ([security hardening](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions)). |
| No `create-github-app-token` step | App tokens must not be minted in the same job as the LLM ([GHSA-8q5r-mmjf-575q](https://github.com/anthropics/claude-code-action/security/advisories/GHSA-8q5r-mmjf-575q)). |
| No `RELEASE_APP_PRIVATE_KEY`, `AGENT_APP_PRIVATE_KEY`, or `secrets.GITHUB_TOKEN` on non-LLM steps | Write credentials stay in publisher jobs only. |
| Allowlisted `secrets.*` only inside the LLM step `with:` / `env:` (`AI_REVIEW_API_KEY`, `OPENROUTER_API_KEY_REVIEWER`, `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, `OPENAI_API_KEY`) | API keys must not leak into earlier/later steps or job `env:`. |
| No repository-controlled execution (`npm ci`, `npm install`, `npm run`, `npx`, `make`, `node`/`bash` on workspace paths) except org `reusables/` or `$RUNNER_TEMP` scripts | LLM context must not be preceded by attacker-controlled code on the ref. |
| Unclassified `uses:` matching `*claude*`, `*codex*`, `*openhands*`, or `*cursor*` fails closed | New LLM actions are added deliberately, not by substring accident. |

## `anthropics/claude-code-action` step rules

| Rule | Rationale |
| --- | --- |
| `github_token: ${{ github.token }}` explicitly | Keeps GitHub access read-only; avoids Claude App/OIDC write paths ([claude-code-action security](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)). |
| `claude_args` includes `--allowedTools`, `--max-turns`, `--max-budget-usd` | Tool, turn, and spend caps are mandatory guardrails. |
| `claude_args` excludes broad `Bash(…)` tools, `--dangerously-skip-permissions`, `bypassPermissions`, and unscoped `Write` | Shell and blanket write must be path-scoped (`Write(/…)` only) ([claude-code-action security](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)). |
| `show_full_output` not `true`; `allowed_non_write_users` absent; `allowed_bots` not `'*'`; `restrict_untrusted_prs` not `false` | Defaults must not widen untrusted PR exposure ([GHSA-8q5r-mmjf-575q](https://github.com/anthropics/claude-code-action/security/advisories/GHSA-8q5r-mmjf-575q)). |
| Pin comment `# vX.Y.Z` ≥ `v1.0.276` (constant in script) | Security fixes ship in tagged releases; bump the constant when adopting newer minimums. |

## `openai/codex-action` step rules

| Rule | Rationale |
| --- | --- |
| `safety-strategy` not `unsafe` | Matches codex-action safe defaults ([action.yml](https://github.com/openai/codex-action/blob/main/action.yml)). |
| `permission-profile: ":read-only"` or `sandbox: read-only` unless the job id is an allowlisted patch producer (`publish`, `apply-patch`, `apply-patches`) | Read-only auditing vs patch-producing publish jobs. |
| `allow-users` not `'*'` | Restrict who can trigger elevated codex modes. |

## Publisher jobs (in workflows that contain LLM jobs)

| Rule | Rationale |
| --- | --- |
| Write-scope jobs must not include LLM steps | Separation of untrusted reasoning (read-only audit) from trusted publishing ([Langfuse create-repo-agent](https://github.com/langfuse/langfuse/tree/main/.agents/skills/create-repo-agent)). |
| Write-scope jobs may only `uses:` `actions/checkout`, `actions/setup-node`, `actions/download-artifact`, `actions/create-github-app-token` (no `run:`) | Publishers execute a fixed, reviewable action graph — no ad-hoc shell on the PR ref in the same workflow as the LLM. |

## Consumer adoption

1. Add an **audit** job (read-only permissions, LLM step) and a **publish** job (write scopes, allowlisted actions only).
2. Run the checker locally: `node --experimental-strip-types .github/scripts/assert-agent-workflows.ts`.
3. For fixture-style tests: `node --experimental-strip-types .github/scripts/assert-agent-workflows.ts --dir test-fixtures/agent-workflows`.

When this repository pins a new reusables release, downstream repos inherit the script via sparse checkout at `job.workflow_sha` and should run the same assertion on their workflow PRs that introduce LLM steps.