---
adr: "0003"
title: Vendor-neutral model access with OpenRouter as the default route
status: accepted
created: 2026-11-15
updated: 2026-12-27
changelog:
  - date: 2026-11-15
    summary: Decided while planning AI review.
  - date: 2026-12-27
    summary: Recorded as an ADR.
---

# ADR 0003: Vendor-neutral model access with OpenRouter as the default route

## Status

Accepted

## Context

Planned org automation, such as [AI pull request review](https://github.com/osloer-industries/.github/issues/33) and
[reviewer comments](https://github.com/osloer-industries/.github/issues/38), needs a language model. Choosing one
vendor's API would tie every workflow to that vendor.

## Decision

- Workflows call any OpenAI-compatible `/chat/completions` endpoint, set by a base URL and a model name.
- The default route is OpenRouter. Every request asks for zero data retention and denies data collection.
- DeepSeek models may be used through OpenRouter. DeepSeek's own API is not called.
- **Data:** only synthetic data, or content that is already public in the repository.
- Model jobs are off until an org or repository variable enables them.
- **Exit:** change the base URL and key. A self-hosted gateway or another provider needs no code change.

## Consequences

- Only features common to OpenAI-compatible endpoints can be relied on.
- Allowed base URLs have to be listed explicitly, because the endpoint is configurable.
- The implementing issues are still open.

## Alternatives considered

- **Managed review apps (Greptile, CodeRabbit):** rejected as the default in issue 33, because their app permissions
  are broad.
- **DeepSeek's own API:** excluded in the
  [draft provider policy](https://github.com/osloer-industries/.github/issues/30), because its privacy policy allows
  storage in China and training on inputs by default.
- **Anthropic's API as the only route:** the same draft policy allows it, with a spend limit, for agents that need it.
  It is not the default.
