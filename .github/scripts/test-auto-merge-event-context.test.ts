import assert from "node:assert/strict";
import { test } from "node:test";
import { resolvePullRequestFields } from "./auto-merge-event-context.ts";

test("resolvePullRequestFields from pull_request", () => {
  const fields = resolvePullRequestFields("pull_request", {
    pull_request: {
      number: 12,
      draft: false,
      body: "body",
      user: { login: "tn819" },
      head: { ref: "feature/x", sha: "abc123" },
    },
  });
  assert.deepEqual(fields, {
    number: 12,
    authorLogin: "tn819",
    headRef: "feature/x",
    headSha: "abc123",
    draft: false,
    body: "body",
  });
});

test("resolvePullRequestFields ignores draft check_suite pull requests", () => {
  const fields = resolvePullRequestFields("check_suite", {
    check_suite: {
      conclusion: "success",
      pull_requests: [
        {
          number: 3,
          draft: true,
          user: { login: "tn819" },
          head: { ref: "draft", sha: "def456" },
        },
        {
          number: 4,
          draft: false,
          user: { login: "tn819" },
          head: { ref: "ok", sha: "789abc" },
        },
      ],
    },
  });
  assert.equal(fields?.number, 4);
});

test("resolvePullRequestFields skips failed check_suite", () => {
  const fields = resolvePullRequestFields("check_suite", {
    check_suite: { conclusion: "failure", pull_requests: [{ number: 1 }] },
  });
  assert.equal(fields, null);
});