# Osloer Industries GitHub standards

Shared **reusable GitHub Actions workflows** for TypeScript repositories. Consumer repos keep thin caller workflows; behavior is maintained here.

Reference contract: [typescript-node-template](https://github.com/osloer-industries/typescript-node-template).

## Reusable workflows

| File | Purpose |
| --- | --- |
| [semantic-pull-request.yml](.github/workflows/semantic-pull-request.yml) | Conventional Commit pull request titles |
| [pr-why-section.yml](.github/workflows/pr-why-section.yml) | Require a non-empty `## Why` at the top of the pull request description |
| [codeql-javascript-typescript.yml](.github/workflows/codeql-javascript-typescript.yml) | CodeQL for JS/TS (optional SARIF artifact mode without Code Scanning upload) |
| [dependency-review.yml](.github/workflows/dependency-review.yml) | Pull request dependency review (`mode: auto` — GitHub on public repos, OSV-Scanner PR on private) |
| [release-please.yml](.github/workflows/release-please.yml) | Release Please (reusable) |
| [sonarqube-cloud-node.yml](.github/workflows/sonarqube-cloud-node.yml) | SonarQube Cloud with npm coverage prep |
| [sonarcloud-zero-issues.yml](.github/workflows/sonarcloud-zero-issues.yml) | Fail when SonarCloud still has OPEN/CONFIRMED PR issues (beyond the Sonar way gate) |
| [node-npm-quality.yml](.github/workflows/node-npm-quality.yml) | `npm ci`, audit, `npm run` via `check-npm-script` (default `check`) |
| [mutation-changed.yml](.github/workflows/mutation-changed.yml) | Stryker on changed `src/` for PRs and merge-queue commits; full mutation script on default-branch push |
| [node-setup-smoke.yml](.github/workflows/node-setup-smoke.yml) | Matrix setup smoke via `setup-npm-script` (default `setup`) |
| [workflow-security.yml](.github/workflows/workflow-security.yml) | actionlint + zizmor (fail-closed, no Python) |
| [auto-merge.yml](.github/workflows/auto-merge.yml) | Approve and enable `gh pr merge --auto` for Dependabot patch/minor and Release Please patch/minor (non-breaking); major or breaking releases get `release:major-hold` for manual merge |
| [ci-passed.yml](.github/workflows/ci-passed.yml) | Final aggregate job: fail unless every `needs` job succeeded (`if: always()`) |
| [ci-paths-scope.yml](.github/workflows/ci-paths-scope.yml) | Paths scope (`run-full-ci`, `workflows-changed`, `product-code-changed`, `run-codeql`) |
| [agent-files-guard.yml](.github/workflows/agent-files-guard.yml) | Reject tracked agent session state and per-tool files (ADR 0010; allows `**/.agents/skills/**`) |
| [agents-md-lint.yml](.github/workflows/agents-md-lint.yml) | AGENTS.md markdownlint and fleet desloppify gate |
| [adr-lint.yml](.github/workflows/adr-lint.yml) | Validate numbered ADRs under `docs/adr/` (frontmatter, sections, changelog) |

### CodeQL SARIF security gate (artifact mode)

When `code-scanning-upload` is `false`, the reusable CodeQL workflow uploads SARIF as a workflow artifact and runs [`.github/scripts/codeql-sarif-security-gate.ts`](.github/scripts/codeql-sarif-security-gate.ts) (Node 24, sparse-checked out from this repository at **`job.workflow_sha`**). Fixture and live tests run from [`.github/workflows/codeql-gate-ci.yml`](.github/workflows/codeql-gate-ci.yml).

Optional `workflow-security.yml` inputs: `min-severity` and `min-confidence` (default empty — report all findings). Invalid values fail closed. See [docs/consuming-workflows.md](docs/consuming-workflows.md).

### Dependency review (GHAS-free on private repos)

Reusable [`dependency-review.yml`](.github/workflows/dependency-review.yml) uses job-level backends so nested reusables are valid. Input `mode` defaults to `auto`: **public** repos run GitHub’s [dependency-review-action](https://github.com/actions/dependency-review-action); **private** repos call Google’s maintained [OSV-Scanner PR workflow](https://google.github.io/osv-scanner/github-action/) (`upload-sarif: false`, `fail-on-vuln: true`). Override with `mode: github` or `mode: osv`.

Check names (stable for branch protection):

| Mode | Required check |
| --- | --- |
| `github` / `auto` on public | **`Review dependency changes`** (one gate job; nested **`OSV PR scan (private repos only)`** skipped) |
| `osv` / `auto` on private | **`Review dependency changes`** gate after **`OSV PR scan (private repos only)`** |

Private OSV path (no GHAS SARIF upload): Google’s nested **`osv-scanner-reusable-pr.yml`** runs with `upload-sarif: false` and `fail-on-vuln: false` so it always publishes scan outputs. The gate job re-uploads SARIF as workflow artifact **`osv-sarif-${{ github.run_id }}`** (same `actions/upload-artifact` pin as CodeQL artifact mode) and enforces new vulnerabilities with **`osv-reporter-action`**. Google also uploads **`OSV Scanner SARIF file`** (5-day retention) from the nested job. Download **`osv-sarif-*`** on the workflow run for triage, like CodeQL’s **`codeql-sarif-*`**.

OSV’s default recursive scan picks up npm **`package-lock.json`** and Bun **`bun.lock`** lockfiles in the caller repo (see [OSV GitHub Action docs](https://google.github.io/osv-scanner/github-action/)).

### SonarCloud zero open issues

SonarCloud’s built-in **Sonar way** quality gate ignores raw open-issue counts (ratings only). Reusable [`sonarcloud-zero-issues.yml`](.github/workflows/sonarcloud-zero-issues.yml) polls until the pull request head commit is analysed, waits for the compute engine to finish, then polls `api/ce/task` (caller-supplied `ceTaskId` from `report-task.txt`, or the pull-request REPORT task from `api/ce/activity`) until **SUCCESS**, then requires a stable `api/issues/search` snapshot (`organization`, `resolved=false`, `issueStatuses=OPEN,CONFIRMED`) before failing on non-zero issues. Script: [`.github/scripts/sonarcloud-zero-issues.ts`](.github/scripts/sonarcloud-zero-issues.ts). The reusable workflow checks out the gate script at **`job.workflow_sha`** (the commit in the caller’s `uses:` pin). Register the job **`SonarCloud zero open issues`** as a required status check in the org ruleset after adopters add the caller workflow.

### Mutation (changed src)

Reusable [`mutation-changed.yml`](.github/workflows/mutation-changed.yml) runs Stryker against changed non-test `src/**/*.ts` on pull requests (via [`.github/scripts/run-mutation-changed.ts`](.github/scripts/run-mutation-changed.ts)) and `npm run test:mutation` (configurable) on pushes to the default branch. Callers must define Stryker and the full mutation npm script locally; pin `uses:` to a full commit SHA; the helper is fetched at **`job.workflow_sha`**.

See [docs/consuming-workflows.md](docs/consuming-workflows.md) for caller YAML, semver tags, Dependabot, and [merge queue (`merge_group`) opt-in](docs/consuming-workflows.md#merge-queue-merge_group).

This repository publishes immutable release tags (`v0.1.0`, `v0.2.0`, … until `v1.0.0`) via [Release Please](.github/workflows/release-please.yml) on `push` to `main` (same pattern as workflow-security — no thin caller with `uses: ./`, which zizmor flags). On each push, the job mints an installation token for the **osloer-reviewer** GitHub App (`vars.OSLOER_RELEASE_APP_ID`, environment **`osloer-reviewer`** secret `RELEASE_APP_PRIVATE_KEY` holding the PEM, scoped to this repository only) so Release Please opens release PRs that trigger CI like any other contributor. The app is installed on the **osloer-industries** org with **Contents**, **Workflows**, and **Pull requests** read and write. A maintainer merges the release PR when checks are green; that merge creates the Git tag (the automatic release step).

## Adoption

1. Replace inlined workflows in a consumer repo with callers from the doc.
2. Pin each `uses:` to the **full commit SHA** behind a [release tag](https://github.com/osloer-industries/.github/releases), with a `# v0.x.y` comment (never `# main` or a branch name).
3. Add Dependabot `github-actions` version updates with the `osloer-reusables` group from the doc so every `osloer-industries/.github` pin bumps in one `ci(deps)` pull request.
