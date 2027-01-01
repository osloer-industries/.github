# Consuming org reusable workflows

Reusable workflows live in this repository under `.github/workflows/`. Call them from any org repository with an immutable commit SHA (update via Dependabot `ci(deps)` pull requests).

## Pinning contract

`osloer-industries/.github` publishes semver Git tags (`v0.1.0`, `v0.2.0`, … until `v1.0.0`) on each release. Consumer repos must pin the **commit SHA** behind a tag, not a branch, and document the release in an end-of-line comment.

```yaml
uses: osloer-industries/.github/.github/workflows/workflow-security.yml@a1b2c3d4e5f6789012345678901234567890abcd # v0.1.0
```

| Do | Do not |
| --- | --- |
| Full 40-character commit SHA from a [release](https://github.com/osloer-industries/.github/releases) | `@main`, `@master`, or any moving branch |
| Trailing `# v0.x.y` matching the release tag | `# main` or other branch names in the comment |
| Bump all org reusables together (see Dependabot below) | Mixed pins on different SHAs across workflows |

Replace `REUSABLES_SHA` and the comment in the examples below with the release you adopt.

```text
uses: osloer-industries/.github/.github/workflows/<file>.yml@REUSABLES_SHA # v0.x.y
```

### Dependabot (consumer repos)

Dependabot `github-actions` version updates bump both marketplace actions and **reusable workflow** `uses:` references, including SHA pins. A `# v0.x.y` comment (as in the example above) lets Dependabot map the pin to a release and open a pull request when a newer tag exists ([changelog](https://github.blog/changelog/2023-03-13-dependabot-updates-support-reusable-workflows-for-github-actions/), [docs](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-version-updates)).

Add or merge this into `.github/dependabot.yml`:

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
    commit-message:
      prefix: "ci(deps)"
    groups:
      osloer-reusables:
        patterns:
          - "osloer-industries/.github*"
```

The `osloer-reusables` group keeps every `osloer-industries/.github` reusable on the same SHA in a single weekly pull request.

## Cloud Agents and CI

Org **AGENTS.md** (in this repository and copied into consumer repos) requires Cloud Agents to **subscribe to GitHub CI on the PR head branch** after each push, then end the turn and react to failure notifications—**not** poll Actions in the shell. Propagate the **Agent workflow** section from [`AGENTS.md`](../AGENTS.md) when adopting reusables in a new repository.

## Available reusables

| Workflow file | Check name(s) | Caller triggers |
| --- | --- | --- |
| `semantic-pull-request.yml` | Semantic pull request | `pull_request` (types: opened, reopened, edited — not `synchronize`) |
| `pr-why-section.yml` | PR Why section (override with `job-name`) | `workflow_call` from the caller CI workflow (`pull_request` job) |
| `codeql-javascript-typescript.yml` | Analyze JavaScript and TypeScript | `workflow_call` when `ci-paths-scope` `run-codeql` is `true` (ready PRs; skip draft PRs; always on `push` / `schedule` / `merge_group` when full CI runs) |
| `dependency-review.yml` | Review dependency changes | `pull_request` |
| `release-please.yml` | Prepare or publish release | `push` to default branch, `workflow_dispatch` |
| `sonarqube-cloud-node.yml` | Analyze | `pull_request`, `push` to default branch |
| `sonarcloud-zero-issues.yml` | SonarCloud zero open issues | `pull_request` (all base branches — no `branches:` filter) |
| `node-npm-quality.yml` | Quality (override with `job-name`) | `pull_request`, `push` to default branch |
| `mutation-changed.yml` | Mutation (override with `job-name`) | `pull_request`, `push` to default branch, `merge_group` (`checks_requested`) on the caller CI workflow |
| `node-setup-smoke.yml` | Setup smoke (matrix) | `pull_request`, `push` to default branch |
| `workflow-security.yml` | Workflow security (actionlint + zizmor) | `pull_request`, `push` to default branch |
| `auto-merge.yml` | Auto-merge (optional; osloer-reviewer) | `schedule` (06:15, 12:15, 18:15 UTC), `workflow_dispatch`, `workflow_call` |
| `ci-passed.yml` | Aggregate required check | Called as the final job in the main CI workflow |
| `agents-md-lint.yml` | AGENTS.md lint (override with `job-name`) | `pull_request`, `push` to default branch |
| `adr-lint.yml` | ADR lint (override with `job-name`) | `pull_request`, `push` to default branch |
| `agent-files-guard.yml` | Agent file guard (`agent-files` job) | `pull_request`, `push` to default branch |

### Reusable workflow inputs (workflow security)

| Input | Default | Purpose |
| --- | --- | --- |
| `min-severity` | `""` (empty) | zizmor minimum severity to **report**. Empty omits `--min-severity` so all severities are reported (strictest org default). Set `medium` or `high` to hide lower-severity findings and relax the gate. |
| `min-confidence` | `""` (empty) | zizmor minimum confidence to **report**. Empty omits `--min-confidence` so all confidence levels are reported (strictest org default). Set `medium` or `high` to hide lower-confidence findings and relax the gate. |

Allowed values match the pinned `zizmor-action` (`informational`, `low`, `medium`, `high` for severity; `low`, `medium`, `high` for confidence; `unknown` is accepted but deprecated by zizmor — use empty instead). Invalid values fail the job before zizmor runs.

### Reusable workflow inputs (Node)

| Workflow | Input | Default | Purpose |
| --- | --- | --- | --- |
| `node-npm-quality.yml` | `package-manager` | `npm` | `npm` (default) or `bun`; any other value fails the job |
| `node-npm-quality.yml` | `bun-version-file` | `""` | Optional Bun version file when `package-manager: bun` (passed to `setup-bun`) |
| `node-npm-quality.yml` | `check-npm-script` | `check` | npm script passed to `npm run` for the quality gate |
| `node-npm-quality.yml` | `project-root` | `""` | Optional subdirectory for install, audit, and run (empty = repo root) |
| `node-npm-quality.yml` | `npm-prefixes-json` | `"[]"` | JSON array of extra `--prefix` paths for `npm ci` and `npm audit` (monorepo helpers, e.g. `["packages/eslint-sonarjs"]`) |
| `node-npm-quality.yml` | `fetch-depth` | `1` | Checkout depth; use `0` when PR jobs run git-based helpers (guardrail notice, changed-path gates) |
| `node-npm-quality.yml` | `pr-pre-check-script` | *(empty)* | Caller script run with `node` on `pull_request` only; sets `GUARDRAIL_BASE_REF` to the PR base SHA |
| `mutation-changed.yml` | `package-manager` | `npm` | `npm` or `bun` for install and full mutation script |
| `mutation-changed.yml` | `bun-version-file` | `""` | Optional Bun version file when `package-manager: bun` |
| `mutation-changed.yml` | `full-npm-script` | `test:mutation` | npm script for full `src/` mutation on default-branch `push` |
| `sonarqube-cloud-node.yml` | `package-manager` | `npm` | `npm` or `bun` for install and coverage script |
| `sonarqube-cloud-node.yml` | `bun-version-file` | `""` | Optional Bun version file when `package-manager: bun` |
| `sonarqube-cloud-node.yml` | `coverage-npm-script` | `test:coverage` | npm script that generates coverage before Sonar upload |
| `sonarcloud-zero-issues.yml` | `project-key` | *(empty → `osloer-industries_<repo>`)* | SonarCloud project key |
| `sonarcloud-zero-issues.yml` | `organization` | `osloer-industries` | Organization segment of the default project key |
| `sonarcloud-zero-issues.yml` | `timeout-minutes` | `20` | Max wait for PR analysis at head SHA |
| `sonarcloud-zero-issues.yml` | `poll-interval-seconds` | `10` | Delay between SonarCloud API polls |
| `sonarcloud-zero-issues.yml` | `issues-settle-polls` | `3` | Consecutive matching open-issue API pages before enforcing zero issues |
| `sonarcloud-zero-issues.yml` | `issues-min-polls` | `3` | Minimum issue API polls before a stable empty snapshot can pass |
| `sonarcloud-zero-issues.yml` | `ce-task-id` | *(empty)* | Sonar `ceTaskId` from `report-task.txt` (`sonarqube-cloud-node.yml` job output `ce-task-id`); polls `api/ce/task` until SUCCESS |
| `node-setup-smoke.yml` | `package-manager` | `npm` | `npm` or `bun` for install and setup script |
| `node-setup-smoke.yml` | `bun-version-file` | `""` | Optional Bun version file when `package-manager: bun` |
| `node-setup-smoke.yml` | `project-root` | `""` | Optional subdirectory for install and run (empty = repo root) |
| `node-setup-smoke.yml` | `setup-npm-script` | `setup` | npm script for the setup CLI |
| `node-setup-smoke.yml` | `smoke-name-prefix` | `@smoke/` | Prefix for `--name`; matrix scenario and `-template` are appended |
| `codeql-javascript-typescript.yml` | `code-scanning-upload` | `true` | When `false`, skips Code Scanning upload (no GHAS required); SARIF artifact + security gate |
| `codeql-javascript-typescript.yml` | `fail-on-sarif-level` | `error` | With `code-scanning-upload: false`, fail on security-tagged SARIF at this level or above |
| `codeql-javascript-typescript.yml` | `source-root` | *(empty)* | Optional directory passed to CodeQL init as `source-root`; empty analyzes from the repository root |
| `agent-files-guard.yml` | `allow-file` | `.github/agent-files.allow` | Opt-in list path (Git glob pathspec per line + non-empty `# reason:` text) |

Callers that previously passed full shell commands should switch to npm script names only (for example `check-npm-script: check` instead of `check-command: npm run check`).

### Agent file guard (ADR 0010)

Org-wide rule: agent session directories, per-tool instruction files, and `*.local.md` must not be tracked unless the repository lists the path in `.github/agent-files.allow` with a Git **glob pathspec** (same rules as the deny list: `**/` for any depth, no leading slash) and a **non-empty** `# reason:` explanation. The reusable always allows `**/.agents/skills/**` (Agent Skills standard). See the template [ADR 0010](https://github.com/osloer-industries/typescript-node-template/blob/main/docs/adr/0010-agent-and-local-files-not-committed.md).

```yaml
  agent-files:
    uses: osloer-industries/.github/.github/workflows/agent-files-guard.yml@REUSABLES_SHA # v0.x.y

  ci-passed:
    needs:
      # …other jobs…
      - agent-files
```

Stable required check name for org rulesets: **`agent-files` / `Agent file guard`** (job id `agent-files`, display name `Agent file guard`).

### Package manager (`npm` vs `bun`)

Reusables that install dependencies and run `package.json` scripts accept `package-manager` (`npm` | `bun`, default `npm`). Invalid values fail before install. Shared install/audit/run logic lives in `.github/actions/package-manager/package-manager.ts`, sparse-checked out from `osloer-industries/.github` at **`job.workflow_sha`** (same pin as the reusable `uses:` — no `./` self-repo path; actionlint does not allow `${{ job.workflow_sha }}` in `uses:` for org composite actions). The composite `action.yml` in that directory mirrors the same commands for tooling audits.

| `package-manager` | Setup | Install | Run | Audit |
| --- | --- | --- | --- | --- |
| `npm` (default) | `actions/setup-node` with `cache: npm` | `npm ci` (`--ignore-scripts` when enabled) | `npm run` | `npm audit --omit=dev` |
| `bun` | `oven-sh/setup-bun` (optional `bun-version-file`) | `bun install --frozen-lockfile` (`--ignore-scripts` when enabled) | `bun run` | `bun audit --production` |

**Bun caller example (quality):**

```yaml
jobs:
  quality:
    uses: osloer-industries/.github/.github/workflows/node-npm-quality.yml@REUSABLES_SHA # v0.x.y
    with:
      package-manager: bun
      bun-version-file: .bun-version
      check-npm-script: check
```

**Documented limitations when using `bun`:**

- **`sonarqube-cloud-node.yml`:** Only install and the coverage script use Bun; Sonar still reads `sonar-project.properties` in the caller (lcov/XML paths must match whatever `bun run <coverage-npm-script>` emits).
- **`mutation-changed.yml`:** Pull-request mutation still shells out to `node_modules/.bin/stryker`; callers need Stryker and config compatible with Bun-installed `node_modules`.
- **`node-setup-smoke.yml`:** Default `scenarios-json` includes `npm-package`; Bun repos should pass a trimmed list (for example `'["plugin","mcp","cli"]'`).

Omit `package-manager` (or set `npm`) to keep existing npm behavior unchanged.

**Exact dependency versions (ADR 0001):** After you bump `node-npm-quality.yml`, the **Quality** job runs
[check-exact-dependencies.ts](../.github/scripts/check-exact-dependencies.ts) before install. Every tracked
`package.json` must pin exact versions in `dependencies`, `devDependencies`, `optionalDependencies`, and
`overrides` (no ranges). Add repository root `.npmrc` with `save-exact=true` when using npm, or
`bunfig.toml` with `[install] exact = true` when using bun. When adopting, copy versions from the existing
lockfile so behaviour stays the same. `engines`, `devEngines`, and `peerDependencies` may keep compatibility
ranges.

This repository's [`ci.yml`](.github/workflows/ci.yml) exercise **npm and bun** via mirrored steps aligned with `node-npm-quality.yml` and `node-setup-smoke.yml` on `test-fixtures/package-manager-smoke/{npm,bun}` (`github.sha` substitutes for `job.workflow_sha` when testing the current commit). Same-repo `workflow_call` with `uses: ./…` fails zizmor `self-repository`; `${{ github.sha }}` in `uses:` fails actionlint — so **Sonar zero open issues** is an **inlined** job in `ci.yml`, and **auto-merge** is triggered directly on the reusable workflow via `schedule` / `workflow_dispatch` (no thin caller).

## Caller examples

### Pull request `## Why` section

Org default template: [`.github/pull_request_template.md`](../.github/pull_request_template.md) in this repository (inherited by other org repos without a local override). Enforce a non-empty `## Why` at the top of the description with the reusable gate (Dependabot and Release Please PRs are exempt).

This repository runs the gate from [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) job **`pr-why-section`** on `pull_request` events (included in **`ci-passed`**). Consumers call the reusable from their main CI workflow:

```yaml
  pr-why-section:
    if: github.event_name == 'pull_request'
    permissions:
      contents: read
    uses: osloer-industries/.github/.github/workflows/pr-why-section.yml@REUSABLES_SHA # v0.x.y

  ci-passed:
    needs:
      # …other jobs…
      - pr-why-section
```

Stable check name: job **`PR Why section`** (override with input `job-name`).

### Semantic pull request title

This repository runs the same thin caller as consumers via [`.github/workflows/pr-title.yml`](../.github/workflows/pr-title.yml) (org pin at the latest release tag; bump the SHA when cutting a new reusables release).

```yaml
name: Pull request title

on:
  pull_request:
    types: [opened, reopened, edited]

permissions:
  contents: read

concurrency:
  group: pr-title-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  semantic-title:
    permissions:
      pull-requests: read
    uses: osloer-industries/.github/.github/workflows/semantic-pull-request.yml@REUSABLES_SHA # v0.x.y
```

### CodeQL

Call CodeQL when `ci-paths-scope` outputs **`run-codeql: 'true'`**. **`run-codeql` is `false` on draft**
`pull_request` events (saves Actions minutes while CI runs on lighter gates). Ready (non-draft) PRs run CodeQL on every
push. Non-PR events still run CodeQL on `push` to the default branch, optional weekly `schedule`, and `merge_group` when
`run-full-ci` is `true`.

**Agents:** open pull requests as **drafts** by default. Mark them ready for review only when the PR is ready to merge:
up to date with `main` (0 commits behind), no merge conflicts, **`ci-passed`** green on the current head, and all review
threads resolved. If the PR falls behind `main` or receives new review comments after being marked ready, convert it back
to draft until those conditions hold again. Caller `pull_request` triggers must include **`ready_for_review`** (with
`opened`, `synchronize`, and `reopened`) so undrafting re-runs CI including CodeQL.

```yaml
  ci-paths-scope:
    uses: osloer-industries/.github/.github/workflows/ci-paths-scope.yml@REUSABLES_SHA # v0.x.y

  codeql:
    needs: ci-paths-scope
    if: |
      needs.ci-paths-scope.outputs.run-full-ci == 'true' &&
      needs.ci-paths-scope.outputs.run-codeql == 'true'
    uses: osloer-industries/.github/.github/workflows/codeql-javascript-typescript.yml@REUSABLES_SHA # v0.x.y
    permissions:
      contents: read
      actions: read
      security-events: write
```

Private repositories without GitHub Advanced Security cannot upload to Code Scanning. Use artifact mode so CodeQL still gates security on `main`:

```yaml
  codeql:
    needs: ci-paths-scope
    if: |
      needs.ci-paths-scope.outputs.run-full-ci == 'true' &&
      needs.ci-paths-scope.outputs.run-codeql == 'true'
    uses: osloer-industries/.github/.github/workflows/codeql-javascript-typescript.yml@REUSABLES_SHA # v0.x.y
    permissions:
      contents: read
      actions: read
    with:
      code-scanning-upload: false
      fail-on-sarif-level: error
```

Cross-repo `workflow_call` on private repositories needs job-level `permissions` (`contents: read`, `actions: read`) on the job that invokes the reusable; without `actions: read`, `github/codeql-action` fails with *Resource not accessible by integration*.

Download the `codeql-sarif-*` workflow artifact for the full SARIF when triaging findings.

Default `queries` is `security-and-quality`. Callers that previously inlined `security-extended` should pass `queries: security-extended` only when that broader query suite is documented for the repo (e.g. coast-fire-visualizer migration).

The security gate runs `.github/scripts/codeql-sarif-security-gate.ts` after a sparse checkout of `osloer-industries/.github` at **`job.workflow_sha`** (the commit in the caller’s `uses:` pin), so consumers execute the same script this repository tests—no caller-local copy.

The gate resolves CodeQL rules from the SARIF driver and query-pack extensions, honors `result.rule` index references, and falls back to each rule’s `defaultConfiguration.level` when a result omits `level`. Missing SARIF files or unparseable SARIF fails the job.

This repository’s `codeql-gate-ci.yml` workflow exercises the gate against SARIF fixtures (`run-shipped-codeql-gate.ts`), runs live CodeQL on an isolated vulnerable fixture (expecting the gate to fail), and mirrors the reusable artifact-mode steps on `test-fixtures/codeql-smoke` via the same sparse-checkout path. A cross-repository `workflow_call` smoke test is not run in this repo’s CI; verify that separately on a consumer such as `lunch-money` after bumping the reusables SHA.

### Dependency review

Input **`mode`** (default **`auto`**) picks the backend. The nested Google reusable stays on a dedicated job (GitHub requires job-level `uses:`). All enforcement runs in a single gate job named **`Review dependency changes`**.

| `mode` | Behavior |
| --- | --- |
| `auto` | GitHub [dependency-review-action](https://github.com/actions/dependency-review-action) on **public** repos; [Google OSV-Scanner PR reusable](https://google.github.io/osv-scanner/github-action/) on **private** repos (`upload-sarif: false`, `fail-on-vuln: true` — no GHAS SARIF upload). |
| `github` | Always dependency-review-action (`fail-on-severity` input, default `high`). |
| `osv` | Always OSV-Scanner PR reusable (same GHAS-free settings). |

**PR check names:**

| Job name | When it appears |
| --- | --- |
| **Review dependency changes** | Always on valid modes — the required gate (GitHub Dependency Review, OSV reporter, or invalid-mode rejection). |
| **OSV PR scan (private repos only)** | **Skipped** on public repos and on `mode: github`; **runs** on private / `mode: osv` before the gate job. |

Invalid `mode` values fail closed inside **Review dependency changes** (no separate skipped job).

**Private OSV SARIF (no Code Scanning upload):** The nested Google reusable runs with `upload-sarif: false` and `fail-on-vuln: false` so scan artifacts are always produced. The gate job:

1. Re-uploads SARIF as **`osv-sarif-${{ github.run_id }}`** (`actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02` — same pin as CodeQL artifact mode).
2. Runs **`osv-reporter-action`** with `fail-on-vuln: true` (the required check outcome).

The nested job also uploads **`OSV Scanner SARIF file`** (default `results.sarif`, **5-day** retention). Prefer **`osv-sarif-*`** on the workflow run for fleet-consistent triage (mirrors **`codeql-sarif-*`**).

OSV uses its default recursive `scan-args` (`-r` + repo root), which scans lockfiles present in the caller tree — including npm **`package-lock.json`** and Bun **`bun.lock`**. No extra secrets.

**Public** repos (template, homeexchange-mcp, vakt, de-invest-sync): default caller below.

**Private** repos (coast-fire-visualizer, lunch-money-de-invest-sync): same caller; `auto` selects OSV automatically. Drop vendored `dependency-diff-audit.mjs` when migrating.

**Caller job permissions (required):** Grant these on the job that `uses:` the reusable (not workflow-wide unless that job is the only job). GitHub validates nested reusables at workflow startup; `mode: auto` on a **public** repo still requires `security-events: write` because the nested Google OSV job is declared.

| Permission | Why |
| --- | --- |
| `contents: read` | Checkout and dependency diff |
| `actions: read` | Download nested workflow artifacts |
| `pull-requests: read` | OSV follow-up job metadata |
| `security-events: write` | Nested Google `osv-scan` (even when `upload-sarif: false`) |

```yaml
name: Dependency review

on:
  pull_request:

concurrency:
  group: dependency-review-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  review:
    permissions:
      contents: read
      actions: read
      pull-requests: read
      security-events: write
    uses: osloer-industries/.github/.github/workflows/dependency-review.yml@REUSABLES_SHA # v0.x.y
```

Explicit OSV (optional — same as `auto` on a private repo):

```yaml
jobs:
  review:
    permissions:
      contents: read
      actions: read
      pull-requests: read
      security-events: write
    uses: osloer-industries/.github/.github/workflows/dependency-review.yml@REUSABLES_SHA # v0.x.y
    with:
      mode: osv
```

### Release Please

**osloer-industries/.github (this repo):** use the osloer-reviewer GitHub App so release PRs run CI (PRs created with `GITHUB_TOKEN` do not, and that path needs the “Allow GitHub Actions to create and approve pull requests” setting). Maintain `vars.OSLOER_RELEASE_APP_ID` and environment **`osloer-reviewer`** secret `RELEASE_APP_PRIVATE_KEY` (PEM for the app; deployment branches **main** only). Install the app on the org with **Contents**, **Workflows**, and **Pull requests** read and write. A maintainer merges the Release Please PR when checks are green; the merge tags the release.

This repository does not use a `release.yml` caller with `uses: ./…` (that form passes actionlint but fails zizmor `self-repository`; the `$/…` form fails actionlint and is not valid on GitHub today). Like [`workflow-security.yml`](.github/workflows/workflow-security.yml), [`release-please.yml`](.github/workflows/release-please.yml) also lists `push` to `main` and runs the release job in-repo.

**Consumer repos** that live in the same repository as their reusable copy may call with `uses: ./.github/workflows/release-please.yml` (actionlint-valid).

**Other consumer repos** can call the reusable with a PAT or org token in `secrets.RELEASE_TOKEN` (workflow-level `contents: read` is enough when minting an app token inside the reusable; otherwise match token permissions). GitHub App path on a consumer (optional inputs mirror the example above):

```yaml
jobs:
  release-please:
    uses: osloer-industries/.github/.github/workflows/release-please.yml@REUSABLES_SHA # v0.x.y
    secrets:
      RELEASE_APP_PRIVATE_KEY: ${{ secrets.MY_RELEASE_APP_PRIVATE_KEY }}
    with:
      release-app-id: ${{ vars.MY_RELEASE_APP_ID }}
      release-app-owner: osloer-industries
      release-app-repositories: my-repo
```

Fallback without a GitHub App (release PRs may not trigger CI):

```yaml
permissions:
  contents: write
  workflows: write
  pull-requests: write

jobs:
  release-please:
    uses: osloer-industries/.github/.github/workflows/release-please.yml@REUSABLES_SHA # v0.x.y
    secrets:
      RELEASE_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

The reusable job uses `permissions: contents: read` when minting an app token with `actions/create-github-app-token` (`permission-contents`, `permission-pull-requests`, and `permission-workflows` set to `write` on the installation token so Release Please can update refs when `main` touches `.github/workflows`); Release Please uses the installation token or `RELEASE_TOKEN` you supply.

### SonarQube Cloud (Node)

```yaml
name: SonarQube Cloud

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: read

concurrency:
  group: sonar-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  analyze:
    uses: osloer-industries/.github/.github/workflows/sonarqube-cloud-node.yml@REUSABLES_SHA # v0.x.y
    secrets:
      SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}
```

The reusable job uses `contents: read` and `pull-requests: read`. When `SONAR_TOKEN` is empty, analysis steps are skipped (covers fork PRs and Dependabot without the secret). Inlined workflows that used `if:` to skip forks can rely on this instead when the token is not passed to untrusted PRs. Repositories with **no** Sonar token (local-only policy) must not adopt this reusable or `sonarcloud-zero-issues.yml`.

### SonarCloud zero open issues

Use this **in addition to** `sonarqube-cloud-node.yml` and/or SonarCloud automatic analysis. It closes the gap where the Sonar way quality gate stays green while MAJOR (or other) issues remain open.

**Stacked pull requests:** trigger on `pull_request` with **no** `branches:` filter so every base branch (including another PR branch) is gated. In SonarCloud, enable pull request analysis for all branches your workflows target (CI scanner: `sonar.pullrequest.*` properties from the scan action; automatic analysis: org integration settings).

**ci-passed wiring:** run this job in the main CI workflow and list it in **`ci-passed` `needs:`** (with Workflow security, CodeQL, quality, and any other gates). Org rulesets should require only **`ci-passed`**, not **`SonarCloud zero open issues`** as a separate required check. `SONAR_TOKEN` must be present as a repository or organization Actions secret; an empty secret fails the job.

**Pull requests only:** on workflows that also run on `push`, set caller job-level `if: github.event_name == 'pull_request'` on the job that calls this reusable (typical job id `sonar-zero-open-issues`). Push runs still upload analysis via `sonarqube-cloud-node.yml`; the zero-issues poll is PR-only. The org `ci-passed` gate allows that job to be **skipped** on non–`pull_request` events only; on `pull_request`, skipped/cancelled/missing results still fail **`ci-passed`**.

```yaml
name: SonarCloud

on:
  pull_request:

permissions:
  contents: read

concurrency:
  group: sonarcloud-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  analyze:
    uses: osloer-industries/.github/.github/workflows/sonarqube-cloud-node.yml@REUSABLES_SHA # v0.x.y
    secrets:
      SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}

  zero-open-issues:
    needs: analyze
    uses: osloer-industries/.github/.github/workflows/sonarcloud-zero-issues.yml@REUSABLES_SHA # v0.x.y
    with:
      ce-task-id: ${{ needs.analyze.outputs.ce-task-id }}
    secrets:
      SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}
```

Repositories that rely only on SonarCloud automatic analysis (no CI scan) can omit `needs: analyze` and call `sonarcloud-zero-issues.yml` alone; the gate waits until the head commit appears on `api/project_pull_requests/list` **and** a pull-request REPORT compute-engine task reaches **SUCCESS** (via `api/ce/activity` / `api/ce/task`).

Pin `uses:` to a **full commit SHA** on `osloer-industries/.github` (Dependabot `ci(deps)` bumps). The reusable job sparse-checkouts the gate script at **`job.workflow_sha`** (the commit in the `uses:` pin), not `github.workflow_sha` (the caller workflow on the caller repo). Callers that want the composite action without a nested reusable should call **`.github/actions/ci-passed-gate@<pin-sha>`** from an inline job (static SHA in `uses:`); the reusable workflow does not support dynamic composite `uses:` refs (actionlint).

Callers need `permissions: contents: read` so the job can check out the org `.github` repository.

### Node/npm quality

```yaml
name: CI

on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  group: ci-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  quality:
    uses: osloer-industries/.github/.github/workflows/node-npm-quality.yml@REUSABLES_SHA # v0.x.y
    with:
      check-npm-script: check
      fetch-depth: 0
      pr-pre-check-script: scripts/check-guardrail-changes.ts
      npm-prefixes-json: '["packages/eslint-sonarjs"]'
```

Bun monorepo (for example lunch-money, vakt): add `package-manager: bun` and, when present, `bun-version-file: .bun-version`. Keep `check-npm-script` and other script inputs as the `package.json` script name (executed with `bun run`).

`npm-ci-ignore-scripts` defaults to `true` (org standard). Adopt `--ignore-scripts` on fleet migration unless a documented install script must run. Prefer a caller `.nvmrc` over a new `node-version` input; homeexchange-mcp should add `.nvmrc` in its migration PR rather than requiring a parallel version pin input.

### Mutation (Stryker, changed src)

Requires caller `package.json` scripts (`test:mutation` or override), Stryker config, and devDependencies. Check name defaults to **`Mutation`**.

```yaml
name: CI

on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  group: ci-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  mutation:
    uses: osloer-industries/.github/.github/workflows/mutation-changed.yml@REUSABLES_SHA # v0.x.y
```

Pin `uses:` to a **full commit SHA**. The PR path checks out `run-mutation-changed.ts` at **`job.workflow_sha`**. On pull requests the helper mutates only changed non-test `src/**/*.ts` (skips when none). On `push` to the default branch, runs `npm run` with `full-npm-script` (default `test:mutation`; 80% break threshold lives in caller Stryker config).

### Setup smoke (template)

```yaml
jobs:
  setup-smoke:
    uses: osloer-industries/.github/.github/workflows/node-setup-smoke.yml@REUSABLES_SHA # v0.x.y
```

### AGENTS.md lint (opt-in fleet desloppify)

Deterministic checks on `AGENTS.md`: shared markdownlint config (no inline disables; target linted from `$RUNNER_TEMP`), line/word budget, filler warnings and emoji errors, cited package scripts, backtick repo paths, versioned org **Agent workflow** block (markers + whitespace-normalised body), and tracked forbidden instruction files (`git ls-files` denylist). No LLM calls.

**Caller setup:** embed the marked region from `.github/agents-org-workflow-block.md` at the reusables pin into the repository root `AGENTS.md`, including `org-agent-workflow` start/end markers and matching version. Adopt the reusable only together with per-repo fixes so the first run is green (no fleet repo passes at current pins without reconciling block, paths, and scripts).

| Input | Default | Purpose |
| --- | --- | --- |
| `agents-path` | `AGENTS.md` | Path to agent instructions |
| `job-name` | `AGENTS.md lint` | Check name |
| `require-org-workflow-block` | `true` | Enforce embedded org block |
| `max-lines` | `220` | Line budget |
| `max-words` | `3500` | Word budget |

```yaml
jobs:
  agents-md-lint:
    uses: osloer-industries/.github/.github/workflows/agents-md-lint.yml@REUSABLES_SHA # v0.x.y

  ci-passed:
    needs:
      # …other jobs…
      - agents-md-lint
    # …
```

When a reusables pin bumps the block version, update the marked region (and marker version) in `AGENTS.md`; the gate prints a unified diff on drift. Pair Dependabot org-reusables bumps with that sync in the same PR.

### ADR lint (fleet Architecture Decision Records)

Validates numbered `docs/adr/NNNN-*.md` files: YAML frontmatter (`adr`, `title`, `status`, `created`, `updated`, `changelog`), H1 title, required sections (`## Status`, `## Context`, `## Decision`, `## Consequences`, `## Alternatives considered`), and calendar dates. It also checks the folder: `README.md`, `TEMPLATE.md` and `.markdownlint.json` exist, file names are `NNNN-lower-kebab-case.md`, numbers are unique, the index links every record, `updated` equals the newest changelog date, and a superseded ADR names its replacement in `superseded-by`. On pull requests, an ADR that changed must also have a new changelog entry. The full standard is [docs/adr/README.md](adr/README.md). When `docs/adr/` is missing or has no numbered ADRs, the job succeeds with a workflow notice (safe before a repository adopts ADRs).

| Input | Default | Purpose |
| --- | --- | --- |
| `job-name` | `ADR lint` | Check name |
| `timeout-minutes` | `5` | Job timeout |

```yaml
jobs:
  adr-lint:
    uses: osloer-industries/.github/.github/workflows/adr-lint.yml@REUSABLES_SHA # v0.x.y

  ci-passed:
    needs:
      # …other jobs…
      - adr-lint
    # …
```

### Auto-merge (Dependabot and Release Please)

Approves and enables **auto-merge** (`gh pr merge --auto` only — merges complete after required checks are green) for low-risk pull requests via the **osloer-reviewer** GitHub App. The reusable workflow does **not** check out pull request code and does **not** use `pull_request_target`.

**Repository safety preflight (required):** before any approval or `gh pr merge --auto`, the workflow verifies that the repository default branch **requires the `ci-passed` status check** (ruleset or branch protection, read with `GITHUB_TOKEN`). If `ci-passed` is not required, the job logs a clear notice and **exits successfully without enabling auto-merge**, because GitHub could merge immediately once auto-merge is turned on.

**Trusted triggers only (ADR 0013):** the job runs on a **`schedule`** (`15 6,12,18 * * *` — 06:15, 12:15, and 18:15 UTC) and **`workflow_dispatch`**, never on `pull_request`, `pull_request_review`, `repository_dispatch`, `workflow_run`, or `pull_request_target`. Each run lists **open** pull requests via the API and applies the same eligibility rules. When a pull request stops being eligible, the workflow calls `gh pr merge --disable-auto`. Expect latency until the next scheduled run after `ci-passed` turns green or reviews land.

**`RELEASE_APP_PRIVATE_KEY`:** the auto-merge job declares **`environment: osloer-reviewer`** (override with workflow_call input `reviewer-environment`). Store the PEM only in that environment (deployment branches **main** only). Do **not** keep a repository, organization, or Dependabot copy of the key — same-repo `pull_request` runs must see length **0** for `secrets.RELEASE_APP_PRIVATE_KEY`.

**Eligibility (skipped cleanly when not met):**

- **Trusted human** (`tn819`, including Cursor cloud agents that push as that login; `allow-human-prs: true`): **does not** self-approve. Enables squash auto-merge only when (1) the latest review from **`osloer-reviewer[bot]`** is `APPROVED`, and (2) a completed check run named **`ci-passed`** on the current head commit has `conclusion: success`. **`greptile-apps[bot]`** approvals are intentionally **not** qualifying — Greptile is advisory; the org merge app is the controlled trust anchor and matches branch-protection review intent.
- **Dependabot** (`github.event.pull_request.user.login == 'dependabot[bot]'`): only `version-update:semver-patch` or `version-update:semver-minor` — **majors never auto-merge**. **Grouped updates** scan every commit message on the branch; if **any** dependency in the group is a major semver bump, auto-merge is refused. **Mixed-author or tampered branches** (non-Dependabot commits, a non-Dependabot committer, or unsigned commits on the Dependabot branch) skip metadata fetch and auto-merge without failing the job. **Cooldown** is enforced in each repo’s `dependabot.yml` (`minimum release age`); the org typescript-node-template defaults are major **30** days, minor **7** days, patch **3** days (and default group **7** days). The reusable workflow does not duplicate that policy because release age is not available reliably from the GitHub API without extra secrets.
- **Release Please** (`osloer-reviewer[bot]`, head ref `release-please--*`, file allowlist): only `CHANGELOG.md`, `**/CHANGELOG.md`, `.release-please-manifest.json`, `package.json`, `package-lock.json`, and `version.txt`; `package.json` / `package-lock.json` diffs must touch the `version` field only (verified via the pull request files API). The release app **does not** approve its own pull requests (GitHub rejects self-approval); eligible release PRs enable auto-merge directly after the semver gate.
- **Release Please semver gate:** patch and minor bumps on **1.0.0 and later** auto-merge when there are no breaking markers. **Pre-1.0 minors always need a human** (only pre-1.0 **patch** releases auto-merge). Skips auto-merge when the major version increases, when the PR body or CHANGELOG diff contains `BREAKING CHANGE` or `⚠ BREAKING CHANGES`, or when the manifest cannot be parsed (fail closed). Major or breaking releases get label **`release:major-hold`** once (or a comment if labeling fails).

**Repository settings (fleet standard):**

1. **Settings → General → Pull Requests:** enable **Allow auto-merge** and **Allow squash merging**; disable merge commits and rebase merging unless the repo has a documented exception (consumers should use **`merge-method: squash`**).
2. **Rulesets / branch protection:** require the **`ci-passed`** check on the default branch (only that aggregate check).
3. **Variables / environment:** `vars.OSLOER_RELEASE_APP_ID` and GitHub Environment **`osloer-reviewer`** with secret `RELEASE_APP_PRIVATE_KEY` (PEM, deployment branches **main** only). Release Please uses the same environment on [`release-please.yml`](.github/workflows/release-please.yml).

**Thin caller (required for consumers):** the reusable’s built-in `schedule` runs only in `osloer-industries/.github`. Consumer repos must add a local wrapper that calls `workflow_call` from `schedule` / `workflow_dispatch` on `main` (never from `pull_request`):

```yaml
name: Auto-merge

on:
  schedule:
    - cron: "15 6,12,18 * * *"
  workflow_dispatch:

permissions:
  contents: read
  pull-requests: read
  checks: read

concurrency:
  group: auto-merge-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  auto-merge:
    uses: osloer-industries/.github/.github/workflows/auto-merge.yml@REUSABLES_SHA # v0.x.y
    with:
      release-app-id: ${{ vars.OSLOER_RELEASE_APP_ID }}
      merge-method: squash
      allow-release-prs: true
      allow-dependabot: true
      allow-human-prs: true
      reviewer-environment: osloer-reviewer
    secrets:
      RELEASE_APP_PRIVATE_KEY: ${{ secrets.RELEASE_APP_PRIVATE_KEY }}
```

Pass `secrets.RELEASE_APP_PRIVATE_KEY` only when the caller job runs on a ref allowed into `osloer-reviewer` (typically `push` / `schedule` on `main`). The environment secret is what the mint step reads after Phase 1 fleet setup.

Do **not** dispatch `auto-merge-ci-passed` from `ci-passed` on `pull_request` — remove those steps when bumping the reusables pin.

`merge-method` is `squash` (default), `merge`, or `rebase`. This repository’s [`.github/workflows/auto-merge.yml`](.github/workflows/auto-merge.yml) uses the same defaults via `workflow_call` inputs when consumers omit overrides.

Rely on org rulesets / branch protection **required status checks** so auto-merge does not complete until every gate is green. In practice register only **`ci-passed`** as required (see below); auto-merge then waits for that single aggregate check.

### ci-passed (single required check)

Run quality/tests, workflow-security, CodeQL, SonarCloud zero-open-issues, and any repo-specific jobs in **one** CI workflow, then end with a job named **`ci-passed`** that `needs:` every upstream job, uses `if: always()`, and fails unless each needed job’s `result` is `success`.

**Preferred aggregate (saves nested workflow billing):** call the composite action
`osloer-industries/.github/.github/actions/ci-passed-gate@REUSABLES_SHA` on a single runner job. The legacy
`ci-passed.yml` reusable remains for older pins.

**Selective `skipped` tolerance** (see `.github/scripts/ci-passed-gate.ts`):

| Job | May be `skipped` when |
| --- | --- |
| `sonar-zero-open-issues` | non–`pull_request` events (PR-only caller job) |
| `sonar-analyze` | `merge_group` only (queue commits skip PR-oriented Sonar analyse; CodeQL and tests still run) |
| `codeql` | `ci-paths-scope` `run-codeql` is `false` (draft PRs, or docs-only `run-full-ci` is `false`) |
| `workflow-security` | job-level `if` skipped the run (no workflow file changes) |
| `fleet-adoption-doc` | `pull_request` when `workflows-changed` is `false`; `push` / `schedule` / `merge_group` when `run-full-ci` is `false` |
| Heavy jobs (`quality`, scanners, …) | `ci-paths-scope` output `run-full-ci` is `false` (docs-only PR) |

**Org rulesets:** require only the check **`ci-passed`**. Do not list individual scanner jobs as required.

**Paths scope:** call `ci-paths-scope.yml` first; gate other jobs with `if: needs.ci-paths-scope.outputs.run-full-ci == 'true'`. Run workflow-security only when `workflows-changed == 'true'` (still under full CI). Gate CodeQL with `run-codeql` (draft PRs off; ready PRs on when full CI runs). Use `pull_request` `types` including `ready_for_review`. Skip CI Sonar jobs on pull requests when `product-code-changed == 'false'` (workflow pins only); `ci-passed-gate` allows that skip.

**PR title caller:** `types: [opened, reopened, edited]` only (not `synchronize`); define `concurrency` on the caller workflow.

```yaml
name: CI

on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
  push:
    branches: [main]
  merge_group:
    types: [checks_requested]
  schedule:
    - cron: "17 3 * * 1"

permissions:
  contents: read
  actions: read

concurrency:
  group: ci-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  ci-paths-scope:
    uses: osloer-industries/.github/.github/workflows/ci-paths-scope.yml@REUSABLES_SHA # v0.x.y

  quality:
    needs: ci-paths-scope
    if: needs.ci-paths-scope.outputs.run-full-ci == 'true'
    uses: osloer-industries/.github/.github/workflows/node-npm-quality.yml@REUSABLES_SHA # v0.x.y

  workflow-security:
    needs: ci-paths-scope
    if: |
      needs.ci-paths-scope.outputs.run-full-ci == 'true' &&
      (github.event_name == 'push' || needs.ci-paths-scope.outputs.workflows-changed == 'true')
    uses: osloer-industries/.github/.github/workflows/workflow-security.yml@REUSABLES_SHA # v0.x.y
    permissions:
      contents: read
      actions: read

  codeql:
    needs: ci-paths-scope
    if: |
      needs.ci-paths-scope.outputs.run-full-ci == 'true' &&
      needs.ci-paths-scope.outputs.run-codeql == 'true'
    uses: osloer-industries/.github/.github/workflows/codeql-javascript-typescript.yml@REUSABLES_SHA # v0.x.y
    permissions:
      contents: read
      actions: read
      security-events: write

  sonar-analyze:
    needs: ci-paths-scope
    if: |
      needs.ci-paths-scope.outputs.run-full-ci == 'true' &&
      github.event_name != 'merge_group'
    uses: osloer-industries/.github/.github/workflows/sonarqube-cloud-node.yml@REUSABLES_SHA # v0.x.y
    secrets:
      SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}

  sonar-zero-open-issues:
    if: github.event_name == 'pull_request' && needs.ci-paths-scope.outputs.run-full-ci == 'true'
    needs:
      - ci-paths-scope
      - sonar-analyze
    uses: osloer-industries/.github/.github/workflows/sonarcloud-zero-issues.yml@REUSABLES_SHA # v0.x.y
    secrets:
      SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}

  ci-passed:
    name: ci-passed
    needs:
      - ci-paths-scope
      - quality
      - workflow-security
      - codeql
      - sonar-analyze
      - sonar-zero-open-issues
    if: always()
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
    steps:
      - uses: osloer-industries/.github/.github/actions/ci-passed-gate@REUSABLES_SHA # v0.x.y
        with:
          needs-json: ${{ toJSON(needs) }}
          github-event-name: ${{ github.event_name }}
```

This repository’s [`ci.yml`](.github/workflows/ci.yml) ends with an **inlined** `ci-passed` job (same
`ci-passed-gate.ts` logic) because same-repo `uses: ./…` fails zizmor and `$/…` fails actionlint here.
Consumers should call **`osloer-industries/.github/.github/actions/ci-passed-gate@REUSABLES_SHA`** on an inline
`ci-passed` job when they want to avoid the legacy `ci-passed.yml` `workflow_call` minute. [`workflow-security.yml`](.github/workflows/workflow-security.yml) still lists
`pull_request` / `push` here so the gate runs on every change to this repository without a same-repo `workflow_call`.
[`pr-title.yml`](.github/workflows/pr-title.yml) omits `synchronize` and sets `concurrency` like other thin callers.

### Merge queue (`merge_group`)

[GitHub merge queues](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue) run CI on temporary `gh-readonly-queue/*` refs before merging. Opt in on the **caller** `ci.yml`:

```yaml
on:
  merge_group:
    types: [checks_requested]
```

In the repository **ruleset** (or branch protection) merge-queue settings, list **`ci-passed`** as a required check—the aggregate job name your workflow exposes (for example `ci-passed / ci-passed` when the workflow and job share that name).

Behaviour with these reusables:

- **Mutation** (`mutation-changed.yml`): changed-file mutation runs on `merge_group`, diffing `github.event.merge_group.base_sha`…`head_sha` (same as pull requests).
- **SonarCloud zero open issues**: remains pull-request-only; the gate allows it to be `skipped` on `merge_group`.
- **Sonar analyse** (`sonarqube-cloud-node.yml`): skip the caller job on `merge_group` (see the `sonar-analyze` `if:` in the CI example above). `ci-passed-gate` allows that skip **only** on `merge_group`.
- **CodeQL, tests, quality, workflow-security**: keep running when `run-full-ci` is true; CodeQL follows `run-codeql` (draft PRs off; ready PRs on).

This repository’s own [`ci.yml`](.github/workflows/ci.yml) lists `merge_group` so the inlined `ci-passed` gate is exercised on queue commits.

### Workflow security (actionlint + zizmor)

Runs [actionlint](https://github.com/rhysd/actionlint) on `.github/workflows` and [zizmor](https://docs.zizmor.sh/) on the **repository root** (default `inputs: .`), so Dependabot config (`.github/dependabot.yml`), composite `action.yml` files, and workflows are audited. Uses SHA-pinned `zizmor-action` with an explicit `version:` input (hash-verified CLI wheel — not `latest`) and `advanced-security: false` so findings fail the job (no SARIF upload). Org defaults leave `min-severity` and `min-confidence` empty so zizmor omits filter flags and reports every finding; invalid threshold inputs fail before zizmor runs. Threshold validation is **inlined in the reusable workflow** (embedded TypeScript heredoc + Node 24), so cross-repo callers always run the script from the pinned reusables commit—no runtime checkout of `osloer-industries/.github`. The editable source is `.github/scripts/validate-zizmor-thresholds.ts`; CI keeps it byte-identical to the inline copy (`node .github/scripts/zizmor-thresholds-inline.ts --check`).

Requires `contents: read` and `actions: read` on the called job (private repos and online audits). For a **standalone caller workflow** (not nested under another reusable), also set workflow-level `actions: read`; without it GitHub can fail the run at startup with zero jobs executed.

**Bumping actionlint** (not managed by Dependabot): in `workflow-security.yml`, update both `ACTIONLINT_VERSION` and `ACTIONLINT_SHA256` on the install step together. Download the matching `actionlint_<version>_linux_amd64.tar.gz` line from the release [`actionlint_<version>_checksums.txt`](https://github.com/rhysd/actionlint/releases) (GitHub release asset digest or the file contents) and paste the `linux_amd64` SHA-256 into `ACTIONLINT_SHA256`.

**Bumping zizmor CLI** (not managed by Dependabot): Dependabot’s `github-actions` updates can bump the `zizmorcore/zizmor-action@…` SHA only. After any action SHA bump, set the `version:` input on the Run zizmor step to an **exact** release that exists under `support/locks/zizmor-<version>.txt` in that action ref ([releases](https://github.com/zizmorcore/zizmor/releases)). Do not use `latest` or leave `version` unset — CI fails closed via `.github/scripts/assert-zizmor-action-pin.ts`.

This repository also lists `pull_request` / `push` on `workflow-security.yml` so the gate runs on every change here without a same-repo `workflow_call` (actionlint **v1.7.12** does not yet accept GitHub’s `$/` self-repository `uses:` form, while zizmor flags `./` for local reusables).

```yaml
name: CI

on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
  push:
    branches: [main]

permissions:
  contents: read
  actions: read

concurrency:
  group: ci-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  workflow-security:
    uses: osloer-industries/.github/.github/workflows/workflow-security.yml@REUSABLES_SHA # v0.x.y
    permissions:
      contents: read
      actions: read
```

Optional relax (fewer reported findings; only when you accept a weaker gate):

```yaml
    with:
      min-severity: medium
      min-confidence: medium
```

## What stays in each repository

- Release Please config and manifest paths
- `sonar-project.properties`
- Domain-specific CI jobs (architecture checks, privacy, skills validation)
- Bun-based quality (future `bun-quality.yml` reusable)
