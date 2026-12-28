/**
 * Require pull request descriptions to open with a non-empty ## Why section.
 * Automated Dependabot and Release Please PRs are exempt.
 */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  isDependabotAuthor,
  isReleaseBotAuthor,
  RELEASE_HEAD_PREFIX,
} from "./auto-merge-eligibility.ts";

export function stripLeadingHtmlComments(body: string): string {
  let rest = body.trimStart();
  for (;;) {
    const match = /^\s*<!--[\s\S]*?-->\s*/u.exec(rest);
    if (match === null) {
      return rest;
    }
    rest = rest.slice(match[0].length).trimStart();
  }
}

export function extractWhySectionBody(body: string): string | null {
  const trimmed = stripLeadingHtmlComments(body);
  const headingMatch = /^##\s+Why\b/im.exec(trimmed);
  if (headingMatch?.index !== 0) {
    return null;
  }
  const contentStart = headingMatch.index + headingMatch[0].length;
  const remainder = trimmed.slice(contentStart);
  const nextHeading = remainder.search(/^##\s+/m);
  const section = nextHeading < 0 ? remainder : remainder.slice(0, nextHeading);
  return section;
}

function isWhyPlaceholderLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return true;
  }
  if (/^-\s*$/u.test(trimmed)) {
    return true;
  }
  if (trimmed === "- **Original request:**" || trimmed === "- **Problem solved:**") {
    return true;
  }
  return /^-\s+\*\*Linked issue:\*\*\s*Closes\s*#\s*$/iu.test(trimmed);
}

export function whySectionNonempty(section: string | null): boolean {
  if (section === null) {
    return false;
  }
  const withoutComments = section.replaceAll(/<!--[\s\S]*?-->/gu, "");
  return withoutComments.split("\n").some((line) => !isWhyPlaceholderLine(line));
}

export interface PrWhyGateInput {
  eventName: string;
  body: string | null | undefined;
  authorLogin: string;
  headRef: string;
}

export function isPrWhyGateExempt(authorLogin: string, headRef: string): boolean {
  if (isDependabotAuthor(authorLogin) || isReleaseBotAuthor(authorLogin)) {
    return true;
  }
  return headRef.startsWith(RELEASE_HEAD_PREFIX);
}

export type PrWhyGateResult =
  | { status: "skip"; reason: string }
  | { status: "pass" }
  | { status: "fail"; reason: string };

export function evaluatePrWhySection(input: PrWhyGateInput): PrWhyGateResult {
  if (input.eventName !== "pull_request") {
    return { status: "skip", reason: `event ${JSON.stringify(input.eventName)}` };
  }
  if (isPrWhyGateExempt(input.authorLogin, input.headRef)) {
    return {
      status: "skip",
      reason: `automated PR author ${JSON.stringify(input.authorLogin)} or head ${JSON.stringify(input.headRef)}`,
    };
  }
  const body = input.body ?? "";
  const section = extractWhySectionBody(body);
  if (!whySectionNonempty(section)) {
    return {
      status: "fail",
      reason:
        "Pull request description must start with a non-empty ## Why section (original request, linked issue, problem solved in plain language). " +
        "See https://github.com/osloer-industries/.github/blob/main/.github/pull_request_template.md",
    };
  }
  return { status: "pass" };
}

function parseEnv(): PrWhyGateInput {
  return {
    eventName: process.env.GITHUB_EVENT_NAME?.trim() ?? "",
    body: process.env.PULL_REQUEST_BODY,
    authorLogin: process.env.PULL_REQUEST_AUTHOR_LOGIN?.trim() ?? "",
    headRef: process.env.PULL_REQUEST_HEAD_REF?.trim() ?? "",
  };
}

export function runPrWhySectionGateFromEnv(): number {
  const result = evaluatePrWhySection(parseEnv());
  if (result.status === "skip") {
    console.log(`PR Why section gate skipped (${result.reason}).`);
    return 0;
  }
  if (result.status === "pass") {
    console.log("PR Why section gate passed.");
    return 0;
  }
  console.error(`::error::${result.reason}`);
  return 1;
}

function isDirectExecution(moduleUrl: string, argvEntry: string | undefined): boolean {
  if (argvEntry === undefined) {
    return false;
  }
  return moduleUrl === pathToFileURL(resolve(argvEntry)).href;
}

if (isDirectExecution(import.meta.url, process.argv[1])) {
  process.exit(runPrWhySectionGateFromEnv());
}