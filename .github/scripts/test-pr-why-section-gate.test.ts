/** Unit tests for pr-why-section-gate.ts */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEPENDABOT_LOGIN,
  RELEASE_BOT_LOGIN,
} from "./auto-merge-eligibility.ts";
import {
  evaluatePrWhySection,
  extractWhySectionBody,
  isPrWhyGateExempt,
  stripLeadingHtmlComments,
  whySectionNonempty,
} from "./pr-why-section-gate.ts";

void test("stripLeadingHtmlComments removes leading agent metadata comments", () => {
  const body =
    "<!-- CURSOR_AGENT_PR_BODY_BEGIN -->\n\n## Why\n\nBecause we need shared templates.\n";
  assert.equal(
    stripLeadingHtmlComments(body),
    "## Why\n\nBecause we need shared templates.\n",
  );
});

void test("extractWhySectionBody requires ## Why as first content", () => {
  assert.equal(extractWhySectionBody("## What\n\nNo.\n"), null);
  assert.equal(
    extractWhySectionBody("## Why\n\nFixes the fleet PR template gap. Closes #3.\n"),
    "\n\nFixes the fleet PR template gap. Closes #3.\n",
  );
});

void test("whySectionNonempty rejects empty template placeholders only", () => {
  const templateOnly = `
- **Original request:**
- **Linked issue:** Closes #
- **Problem solved:**
`;
  assert.equal(whySectionNonempty(templateOnly), false);
  assert.equal(whySectionNonempty("Ship org-wide PR template and gate.\n"), true);
});

void test("isPrWhyGateExempt for Dependabot, Release Please, and release branches", () => {
  assert.equal(isPrWhyGateExempt(DEPENDABOT_LOGIN, "dependabot/npm_and_yarn-foo"), true);
  assert.equal(isPrWhyGateExempt(RELEASE_BOT_LOGIN, "main"), true);
  assert.equal(isPrWhyGateExempt("human", "release-please--branches--main"), true);
  assert.equal(isPrWhyGateExempt("human", "cursor/feature"), false);
});

void test("evaluatePrWhySection skips off pull_request and passes valid body", () => {
  assert.equal(
    evaluatePrWhySection({
      eventName: "push",
      body: "",
      authorLogin: "human",
      headRef: "main",
    }).status,
    "skip",
  );
  assert.equal(
    evaluatePrWhySection({
      eventName: "pull_request",
      body: "## Why\n\nUsers asked for a shared template.\n",
      authorLogin: "human",
      headRef: "feature",
    }).status,
    "pass",
  );
});

void test("evaluatePrWhySection fails when ## Why is missing or empty", () => {
  const fail = evaluatePrWhySection({
    eventName: "pull_request",
    body: "## What changed\n\nStuff\n",
    authorLogin: "human",
    headRef: "feature",
  });
  assert.equal(fail.status, "fail");

  const emptyWhy = evaluatePrWhySection({
    eventName: "pull_request",
    body: "## Why\n\n- **Original request:**\n",
    authorLogin: "human",
    headRef: "feature",
  });
  assert.equal(emptyWhy.status, "fail");
});