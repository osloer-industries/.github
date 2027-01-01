# Architecture Decision Records

This is the ADR standard for every osloer-industries repository, followed by this repository's own records.
The reasons behind it are in [ADR 0001](0001-org-adr-standard.md).

## When to write one

Write an ADR when a decision is costly to reverse, or when a new contributor would ask why. Always write one when you
choose, replace or drop an external provider.

## Folder

```text
docs/adr/
  README.md            index of every record, linking each file
  TEMPLATE.md          copy of this repository's template
  .markdownlint.json   the repository's Markdown rules with MD025 off
  0001-short-title.md  one decision per file
```

- File names are `NNNN-lower-kebab-case.md`. Numbers are unique and never reused.
- No other Markdown files belong in the folder.

## Record

- Frontmatter: `adr`, `title`, `status`, `created`, `updated` and `changelog`.
- Sections: Status, Context, Decision, Consequences, Alternatives considered.
- Status is `proposed`, `accepted`, `deprecated` or `superseded`. The Status section holds that one word.
- On every edit, however small, add a `changelog` entry and set `updated` to its date. Pull requests fail without it.
- To reverse a decision, write a new ADR and set the old one to `superseded`, with
  `superseded-by: "NNNN"` in its frontmatter.

## External providers

The Decision section of a provider ADR also states:

- what the provider is used for;
- which data it receives, and in which region;
- the plan or cost model;
- how to leave.

Leave account IDs, prices you negotiated and other private details out of public repositories.

## Backfilling

Use the original date for `created` when there is evidence of it, and link the evidence. If the reason was never
recorded, say so in the record and keep it `proposed` until the owner confirms it. Do not reconstruct a reason.

## Checks

[check-adrs.ts](../../.github/scripts/check-adrs.ts) enforces the folder and record rules through the reusable
workflow `adr-lint.yml`. It cannot check whether a provider is missing an ADR; reviewers do that.

## Index

| ADR | Title | Status |
| --- | --- | --- |
| [0001](0001-org-adr-standard.md) | One ADR standard for every repository | Accepted |
| [0002](0002-langfuse-cloud-eu-for-evals.md) | Langfuse Cloud EU for evals and LLM tracing | Accepted |
| [0003](0003-vendor-neutral-model-access.md) | Vendor-neutral model access with OpenRouter as the default route | Accepted |
| [0004](0004-sonarqube-cloud-quality-gate.md) | SonarQube Cloud as the hosted quality gate | Accepted |
