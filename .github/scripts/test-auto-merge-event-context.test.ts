import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fieldsFromPullRequest,
  pullRequestNumbersFromPayload,
  resolvePullRequestFields,
  workflowRunEligible,
  type PullRequestEventFields,
} from "./auto-merge-event-context.ts";

test("fieldsFromPullRequest rejects thin workflow_run stub without author", () => {
  const fields = fieldsFromPullRequest({
    number: 9,
    head: { ref: "feature/x", sha: "abc" },
  });
  assert.equal(fields, null);
});

test("resolvePullRequestFields fetches when embedded PR is thin", () => {
  const fetched: PullRequestEventFields = {
    number: 9,
    authorLogin: "tn819",
    headRef: "feature/x",
    headSha: "abc",
    draft: false,
    body: "",
  };
  const fields = resolvePullRequestFields(
    "workflow_run",
    {
      workflow_run: {
        conclusion: "success",
        event: "pull_request",
        name: "CI",
        pull_requests: [{ number: 9, head: { ref: "feature/x", sha: "abc" } }],
      },
    },
    "CI",
    (_repo, _token, n) => (n === 9 ? fetched : null),
    "osloer-industries/demo",
    "token",
  );
  assert.deepEqual(fields, fetched);
});

test("workflowRunEligible rejects wrong workflow name", () => {
  assert.equal(
    workflowRunEligible(
      { conclusion: "success", event: "pull_request", name: "Release" },
      "CI",
    ),
    false,
  );
});

test("pullRequestNumbersFromPayload from pull_request", () => {
  const numbers = pullRequestNumbersFromPayload(
    "pull_request",
    { pull_request: { number: 12 } },
    "CI",
  );
  assert.deepEqual(numbers, [12]);
});

test("resolvePullRequestFields from pull_request without API", () => {
  const fields = resolvePullRequestFields(
    "pull_request",
    {
      pull_request: {
        number: 12,
        draft: false,
        body: "body",
        user: { login: "tn819" },
        head: { ref: "feature/x", sha: "abc123" },
      },
    },
    "CI",
    () => {
      throw new Error("fetch should not run");
    },
    "osloer-industries/demo",
    "token",
  );
  assert.equal(fields?.number, 12);
  assert.equal(fields?.authorLogin, "tn819");
});