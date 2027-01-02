<!-- org-agent-workflow:start v0.1.8 -->

## Agent workflow (org-wide, keep identical across osloer-industries repos)

These rules apply to every agent (Claude, Codex, Cursor, Grok, any other) working in this repo.

### Quality

- Never cut corners on quality or architecture. Fix root causes. No `continue-on-error`, `|| true`, skipped or
  deleted tests, lowered thresholds, ignore or suppress comments, `NOSONAR`, exclusions, new lint/Sonar rule
  exceptions or overrides, audit ignores, `--legacy-peer-deps`, or `--force`.
- SonarCloud issues are resolved only by fixing code, never by marking them false positive or won't-fix.
- TypeScript first: write all code, scripts, and tooling in TypeScript (use the repo's runtime and
  package manager (`engines` / `packageManager`)). Use another language only when absolutely
  necessary for performance or because a required library exists only there, and justify the
  exception in the PR. Never Python for repo scripts.
- `AGENTS.md` is the only agent instruction file; never add `CLAUDE.md` or tool-specific rule files.
- **Exact dependency versions:** Use exact pins in `dependencies`, `devDependencies`,
  `optionalDependencies`, and `overrides` (no `^`, `~`, `>=`, `*`, `x`, or other ranges).
  `engines`, `devEngines`, and `peerDependencies` may use ranges (compatibility constraints, not
  installs). npm repos set `save-exact=true` in `.npmrc`; bun repos set `[install] exact = true` in
  `bunfig.toml`. CI installs with a frozen lockfile only (`npm ci` / `bun install --frozen-lockfile`).
  When converting a repo, take versions from the current lockfile so behaviour does not change.
  Dependabot cooldown and grouping stay as they are.

### CI and workflows

- Pin GitHub Actions by full commit SHA with an accurate version comment. Org reusables from
  `osloer-industries/.github` are pinned `@<full sha> # v0.x.y` (a release tag, never `# main`).
- Every CI job feeds the single `ci-passed` aggregate job, including Workflow security, CodeQL and the SonarCloud
  zero-issues job. `ci-passed` is the only required status check.
- Only Dependabot patch/minor bumps and patch/minor release PRs auto-merge. Majors (or pre-1.0 breaking changes)
  never auto-merge; they wait for a human.
- Run the repo's linters, tests and pre-commit checks locally before pushing. The pre-commit hook is never skipped
  (`--no-verify` is not allowed).
- Never poll CI from the shell. If your environment delivers CI notifications for the PR head, wait for them and fix
  failures; otherwise push and stop.

### Issues, labels, assignment and status

- Status is one label per open issue: `status:ready` (free), `status:blocked` (add a "blocked by" link) or
  `status:needs-decision` (owner). On `owner-task` issues agents only draft and comment.
- Claim only a ready issue with no assignee, open PR or `claim:` comment under 48 hours old: assign your account and
  comment `claim: <agent and session>`, since agents share accounts. One claimant per issue.
- A claim idle for 48 hours with no open PR has lapsed; say you are taking over, then claim.
- In the PR, write `Closes #<issue>` and remove `status:ready`. If you stop early, comment what is left and unassign.
- After closing an issue, mark those it unblocked `status:ready`. Epics may add rules, not replace these.
- No issue: say so in the PR. No status labels: claim anyway and tell the owner; do not create labels without approval.

### Pull requests

- Open every PR with a plain-language `## Why` at the top (original request, linked issue such as `Closes #…`,
  and the problem solved). Use the [org pull request template](https://github.com/osloer-industries/.github/blob/main/.github/pull_request_template.md);
  see the repository `AGENTS.md` for repo-specific verification steps.
- Open pull requests as **drafts** by default. Mark them ready for review only when the PR is ready to merge: up to date
  with the default branch (0 commits behind), no merge conflicts, **`ci-passed`** green on the current head (pending is
  not ready), and all review threads resolved (no open SonarCloud issues or outstanding requested changes). If the PR
  falls behind the default branch or receives new review comments after being marked ready, convert it back to draft
  until those conditions hold again. CodeQL skips draft PRs; caller `pull_request` triggers need
  `ready_for_review` so undrafting re-runs CI.
- Keep PRs focused and reviewable, link the issues they close, and prefer simplification (less code, fewer
  dependencies, removed duplication).
- Resolve conflicts by merging the base branch in. Never rebase a pushed branch, never force-push, never bypass
  branch protection.
- Fix anything that blocks merge readiness yourself. Ask a human only when a real decision or ambiguity needs one.
- Never touch secrets, permissions, repo settings or rulesets without explicit human approval.

### Architecture Decision Records (ADRs)

- Numbered ADRs live under docs/adr/ (four-digit prefix filenames) and follow the template at
  docs/adr/TEMPLATE.md in osloer-industries/.github.
- Every numbered ADR uses YAML frontmatter with: `adr` (4-digit quoted string matching the filename prefix),
  `title` (matching the H1 after the `ADR NNNN:` prefix), `status` (`proposed`, `accepted`, `deprecated`, or
  `superseded`, matching the first non-empty line under `## Status`), `created` and `updated` (`YYYY-MM-DD`,
  with `updated` on or after `created`), and a non-empty `changelog` list of `{ date: YYYY-MM-DD, summary }` entries
  with real calendar dates.
- Whenever you edit an existing numbered ADR, bump `updated` and append a `changelog` entry.
- Keep a docs/adr/.markdownlint.json that disables `MD025` (YAML `title` plus H1 false positive) while respecting repo
  `MD013` line-length limits elsewhere.

<!-- org-agent-workflow:end -->