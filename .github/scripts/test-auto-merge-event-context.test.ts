import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fieldsFromPullRequest,
  pullRequestNumbersFromPayload,
  resolvePullRequestFields,
  type PullRequestEventFields,
} from "./auto-merge-event-context.ts";

void test("fieldsFromPullRequest rejects thin pull request stub without author", () => {
  const fields = fieldsFromPullRequest({
    number: 9,
    head: { ref: "feature/x", sha: "abc" },
  });
  assert.equal(fields, null);
});

void test("resolvePullRequestFields fetches when repository_dispatch has PR number only", () => {
  const fetched: PullRequestEventFields = {
    number: 9,
    authorLogin: "tn819",
    headRef: "feature/x",
    headSha: "abc",
    draft: false,
    body: "",
  };
  const fields = resolvePullRequestFields(
    "repository_dispatch",
    {
      client_payload: { pull_request_number: 9 },
    },
    (_repo, _token, n) => (n === 9 ? fetched : null),
    "osloer-industries/demo",
    "token",
  );
  assert.deepEqual(fields, fetched);
});

void test("pullRequestNumbersFromPayload rejects invalid repository_dispatch payload", () => {
  const numbers = pullRequestNumbersFromPayload("repository_dispatch", {
    client_payload: { pull_request_number: "not-a-number" },
  });
  assert.deepEqual(numbers, []);
});

void test("pullRequestNumbersFromPayload from pull_request", () => {
  const numbers = pullRequestNumbersFromPayload("pull_request", {
    pull_request: { number: 12 },
  });
  assert.deepEqual(numbers, [12]);
});

void test("resolvePullRequestFields from pull_request without API", () => {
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
    () => {
      throw new Error("fetch should not run");
    },
    "osloer-industries/demo",
    "token",
  );
  assert.equal(fields?.number, 12);
  assert.equal(fields?.authorLogin, "tn819");
});