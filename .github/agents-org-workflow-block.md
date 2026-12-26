<!-- org-agent-workflow:start v0.1.5 -->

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

- An open issue carries one status label: `status:ready` (free to claim), `status:blocked` (waiting on another
  issue, recorded as a "blocked by" link) or `status:needs-decision` (waiting on the owner). `owner-task` marks work
  only the owner can do. Agents may draft and comment on it, nothing more.
- Before you start, check that the issue is `status:ready`, has no assignee, no `claim:` comment from the last
  48 hours and no open PR.
- Claim before you change code: assign the account you work as and comment `claim: <agent and session>`. Several agents
  share one account, so the comment says which agent holds the issue. One claimant per issue.
- A claim with no activity for 48 hours and no open PR has lapsed. Comment that you are taking over, then claim.
- When you open the PR, put `Closes #<issue>` in its body and remove `status:ready`. The merge closes the issue.
- If you stop early, comment what is left, remove your assignment and restore the right status label.
- When an issue closes, move issues it was blocking to `status:ready` once all their blockers are closed.
- If the task has no issue, say so in the PR. If the repo lacks these labels, claim by assignment and comment, and tell
  the owner. Do not create or rename labels without approval.
- An epic may add rules (branch names, PR size). They do not replace these.

### Pull requests

- Keep PRs focused and reviewable, link the issues they close, and prefer simplification (less code, fewer
  dependencies, removed duplication).
- Resolve conflicts by merging the base branch in. Never rebase a pushed branch, never force-push, never bypass
  branch protection.
- A PR is ready for review only when all of these hold: it has no conflicts and is up to date with the default
  branch; every check on the current head is green (pending is not ready); and it has no unresolved review threads,
  requested changes or open SonarCloud issues. Fix anything short of that yourself. Ask a human only when a real
  decision or ambiguity needs one.
- Never touch secrets, permissions, repo settings or rulesets without explicit human approval.

### Architecture Decision Records (ADRs)

- Numbered ADRs live under `docs/adr/` (four-digit prefix filenames) and follow `docs/adr/TEMPLATE.md`.
- Every numbered ADR uses YAML frontmatter with: `adr` (4-digit quoted string matching the filename prefix),
  `title` (matching the H1 after the `ADR NNNN:` prefix), `status` (`proposed`, `accepted`, `deprecated`, or
  `superseded`, matching the first non-empty line under `## Status`), `created` and `updated` (`YYYY-MM-DD`,
  with `updated` on or after `created`), and a non-empty `changelog` list of `{ date: YYYY-MM-DD, summary }` entries
  with real calendar dates.
- Whenever you edit an existing numbered ADR, bump `updated` and append a `changelog` entry.
- Keep `docs/adr/.markdownlint.json` disabling `MD025` (YAML `title` plus H1 false positive) while respecting repo
  `MD013` line-length limits elsewhere.

<!-- org-agent-workflow:end -->