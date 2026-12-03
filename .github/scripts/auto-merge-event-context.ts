#!/usr/bin/env node
/**
 * Resolve pull request fields for auto-merge across pull_request, pull_request_review,
 * and check_suite workflow events (and workflow_call callers that forward those events).
 */
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface PullRequestEventFields {
  number: number;
  authorLogin: string;
  headRef: string;
  headSha: string;
  draft: boolean;
  body: string;
}

interface GithubUserLike {
  login?: string;
}

interface GithubPullRequestLike {
  number?: number;
  draft?: boolean;
  body?: string | null;
  user?: GithubUserLike;
  head?: { ref?: string; sha?: string };
}

interface GithubEventPayload {
  pull_request?: GithubPullRequestLike;
  check_suite?: {
    conclusion?: string;
    pull_requests?: GithubPullRequestLike[];
  };
}

function writeOutput(name: string, value: string): void {
  const outputPath = (process.env.GITHUB_OUTPUT ?? "").trim();
  if (outputPath.length === 0) {
    return;
  }
  const escaped = value.replaceAll("\n", "%0A");
  appendFileSync(outputPath, `${name}=${escaped}\n`, "utf8");
}

function fieldsFromPullRequest(pr: GithubPullRequestLike): PullRequestEventFields | null {
  const number = pr.number;
  const authorLogin = (pr.user?.login ?? "").trim();
  const headRef = (pr.head?.ref ?? "").trim();
  const headSha = (pr.head?.sha ?? "").trim();
  if (number === undefined || !Number.isInteger(number) || number <= 0) {
    return null;
  }
  if (authorLogin.length === 0 || headRef.length === 0 || headSha.length === 0) {
    return null;
  }
  return {
    number,
    authorLogin,
    headRef,
    headSha,
    draft: pr.draft === true,
    body: pr.body ?? "",
  };
}

export function resolvePullRequestFields(
  eventName: string,
  payload: GithubEventPayload,
): PullRequestEventFields | null {
  const normalized = eventName.trim();
  if (normalized === "pull_request" || normalized === "pull_request_review") {
    const pr = payload.pull_request;
    if (pr === undefined) {
      return null;
    }
    return fieldsFromPullRequest(pr);
  }
  if (normalized === "check_suite") {
    const conclusion = (payload.check_suite?.conclusion ?? "").trim().toLowerCase();
    if (conclusion !== "success") {
      return null;
    }
    const prs = payload.check_suite?.pull_requests;
    if (!Array.isArray(prs)) {
      return null;
    }
    for (const pr of prs) {
      const fields = fieldsFromPullRequest(pr);
      if (fields !== null && !fields.draft) {
        return fields;
      }
    }
    return null;
  }
  return null;
}

export function emitPullRequestContextFromEnv(env: NodeJS.ProcessEnv): void {
  const eventName = (env.GITHUB_EVENT_NAME ?? "").trim();
  const eventPath = (env.GITHUB_EVENT_PATH ?? "").trim();
  if (eventPath.length === 0) {
    console.error("::error::GITHUB_EVENT_PATH is required.");
    process.exit(1);
  }

  let payload: GithubEventPayload;
  try {
    payload = JSON.parse(readFileSync(eventPath, "utf8")) as GithubEventPayload;
  } catch {
    console.error("::error::Failed to parse GITHUB_EVENT_PATH as JSON.");
    process.exit(1);
  }

  const fields = resolvePullRequestFields(eventName, payload);
  if (fields === null) {
    writeOutput("proceed", "false");
    console.log(`Skipping auto-merge: no pull request context for event ${JSON.stringify(eventName)}.`);
    return;
  }
  if (fields.draft) {
    writeOutput("proceed", "false");
    console.log("Skipping auto-merge: pull request is a draft.");
    return;
  }

  writeOutput("proceed", "true");
  writeOutput("pull_request_number", String(fields.number));
  writeOutput("author_login", fields.authorLogin);
  writeOutput("head_ref", fields.headRef);
  writeOutput("head_sha", fields.headSha);
  writeOutput("pr_body", fields.body);
  console.log(
    `Resolved pull request #${fields.number} (${fields.authorLogin}, head ${fields.headRef}) for auto-merge.`,
  );
}

function main(): void {
  emitPullRequestContextFromEnv(process.env);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}