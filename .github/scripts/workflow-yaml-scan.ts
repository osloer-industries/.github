/**
 * Line- and indent-based helpers for GitHub Actions workflow YAML (no YAML parser dependency).
 */

const JOB_HEADER_LINE = /^ {2}([\w][\w-]*):\s*$/;

export type JobSpan = {
  readonly id: string;
  readonly startLine: number;
  readonly endLine: number;
};

/** Top-level `jobs:` entries (1-based line numbers). */
export function listJobSpans(lines: readonly string[]): JobSpan[] {
  const spans: JobSpan[] = [];
  let inJobs = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line === "jobs:") {
      inJobs = true;
      continue;
    }
    if (!inJobs) {
      continue;
    }
    if (line.length > 0 && !line.startsWith("  ")) {
      break;
    }
    const match = JOB_HEADER_LINE.exec(line);
    if (match === null) {
      continue;
    }
    const id = match[1] ?? "";
    const startLine = i + 1;
    let endLine = lines.length;
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j] ?? "";
      if (next.length > 0 && !next.startsWith("    ")) {
        if (JOB_HEADER_LINE.test(next)) {
          endLine = j;
          break;
        }
        if (!next.startsWith("  ")) {
          endLine = j;
          break;
        }
      }
    }
    spans.push({ id, startLine, endLine });
    i = endLine - 1;
  }
  return spans;
}

export function jobLines(lines: readonly string[], span: JobSpan): string[] {
  return lines.slice(span.startLine - 1, span.endLine);
}

export type StepSpan = {
  readonly index: number;
  readonly startLine: number;
  readonly endLine: number;
};

function stepsSectionStart(jobSlice: readonly string[]): number {
  for (let i = 0; i < jobSlice.length; i++) {
    if ((jobSlice[i] ?? "").trim() === "steps:") {
      return i;
    }
  }
  return -1;
}

function stepExclusiveEnd(jobSlice: readonly string[], start: number): number {
  for (let j = start + 1; j < jobSlice.length; j++) {
    const next = jobSlice[j] ?? "";
    if (next.startsWith("      - ") || (next.length > 0 && !next.startsWith("        "))) {
      return j;
    }
  }
  return jobSlice.length;
}

/** Step list for a job slice (lines at 4-space job indent). */
export function listStepSpans(jobSlice: readonly string[]): StepSpan[] {
  const spans: StepSpan[] = [];
  const stepsStart = stepsSectionStart(jobSlice);
  if (stepsStart < 0) {
    return spans;
  }
  let stepIndex = 0;
  for (let i = stepsStart + 1; i < jobSlice.length; i++) {
    const line = jobSlice[i] ?? "";
    if (!line.startsWith("      - ")) {
      if (line.length > 0 && !line.startsWith("        ") && !line.startsWith("      ")) {
        break;
      }
      continue;
    }
    const end = stepExclusiveEnd(jobSlice, i);
    spans.push({ index: stepIndex, startLine: i, endLine: end });
    stepIndex += 1;
    i = end - 1;
  }
  return spans;
}

function lineKey(line: string, indent: number): string | null {
  if (!line.startsWith(" ".repeat(indent))) {
    return null;
  }
  const colon = line.indexOf(":", indent);
  if (colon < 0) {
    return null;
  }
  const key = line.slice(indent, colon).trim();
  if (!/^[\w-]+$/.test(key)) {
    return null;
  }
  return key;
}

function readBlockScalar(
  lines: readonly string[],
  startIndex: number,
  contentIndent: number,
): { text: string; nextIndex: number } {
  const parts: string[] = [];
  let i = startIndex + 1;
  for (; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.length === 0) {
      parts.push("");
      continue;
    }
    if (!line.startsWith(" ".repeat(contentIndent))) {
      break;
    }
    parts.push(line.slice(contentIndent));
  }
  return { text: parts.join("\n"), nextIndex: i };
}

/** Read scalar / block value after `key:` on a step line (8-space step body indent). */
export function readStepValue(
  stepSlice: readonly string[],
  key: string,
): string | null {
  const keyPrefix = `        ${key}:`;
  for (let i = 0; i < stepSlice.length; i++) {
    const line = stepSlice[i] ?? "";
    if (!line.startsWith(keyPrefix)) {
      continue;
    }
    const inline = line.slice(keyPrefix.length).trim();
    if (inline.length > 0) {
      if (inline === "|" || inline === ">" || inline === "|-") {
        return readBlockScalar(stepSlice, i, 10).text;
      }
      return inline;
    }
    const next = stepSlice[i + 1] ?? "";
    if (next.startsWith("          ")) {
      if (next.trim().startsWith("{")) {
        return next.trim();
      }
      return readBlockScalar(stepSlice, i, 10).text;
    }
    return "";
  }
  return null;
}

export type ParsedStep = {
  readonly uses: string | null;
  readonly run: string | null;
  readonly withEntries: ReadonlyMap<string, string>;
  readonly envEntries: ReadonlyMap<string, string>;
};

function normalizeStepLine(line: string): string {
  let trimmed = line.trimStart();
  if (trimmed.startsWith("- ")) {
    trimmed = trimmed.slice(2);
  }
  return trimmed;
}

function parseUsesRun(stepSlice: readonly string[]): { uses: string | null; run: string | null } {
  let uses: string | null = null;
  let run: string | null = null;
  for (const line of stepSlice) {
    const trimmed = normalizeStepLine(line);
    if (trimmed.startsWith("uses:")) {
      uses = trimmed.slice("uses:".length).trim();
    }
    if (trimmed.startsWith("run:")) {
      const inline = trimmed.slice("run:".length).trim();
      if (inline.length > 0) {
        run = inline;
      }
    }
  }
  if (run === null) {
    const blockRun = readStepValue(stepSlice, "run");
    if (blockRun !== null && blockRun.length > 0) {
      run = blockRun;
    }
  }
  return { uses, run };
}

function setMappingValue(
  stepSlice: readonly string[],
  target: Map<string, string>,
  index: number,
  childKey: string,
  rest: string,
): number {
  if (rest === "|" || rest === ">" || rest === "|-") {
    const block = readBlockScalar(stepSlice, index, 12);
    target.set(childKey, block.text);
    return block.nextIndex;
  }
  if (rest.length > 0) {
    target.set(childKey, rest);
    return index + 1;
  }
  const block = readBlockScalar(stepSlice, index, 12);
  target.set(childKey, block.text);
  return block.nextIndex;
}

function parseStepMappingBlock(
  stepSlice: readonly string[],
  header: string,
  target: Map<string, string>,
): void {
  let i = 0;
  while (i < stepSlice.length) {
    const line = stepSlice[i] ?? "";
    if (!line.startsWith(header)) {
      i += 1;
      continue;
    }
    const inline = line.slice(header.length).trim();
    if (inline.startsWith("{")) {
      parseFlowMapping(inline, target);
      i += 1;
      continue;
    }
    i += 1;
    while (i < stepSlice.length) {
      const child = stepSlice[i] ?? "";
      if (!child.startsWith("          ")) {
        break;
      }
      const childKey = lineKey(child, 10);
      if (childKey === null) {
        i += 1;
        continue;
      }
      const afterColon = child.indexOf(":", 10);
      const rest = afterColon >= 0 ? child.slice(afterColon + 1).trim() : "";
      i = setMappingValue(stepSlice, target, i, childKey, rest);
    }
  }
}

export function parseStep(stepSlice: readonly string[]): ParsedStep {
  const { uses, run } = parseUsesRun(stepSlice);
  const withEntries = new Map<string, string>();
  const envEntries = new Map<string, string>();
  parseStepMappingBlock(stepSlice, "        with:", withEntries);
  parseStepMappingBlock(stepSlice, "        env:", envEntries);
  return { uses, run, withEntries, envEntries };
}

function parseFlowMapping(text: string, target: Map<string, string>): void {
  const inner = text.trim().replace(/^\{/, "").replace(/\}$/, "");
  const parts = splitFlowPairs(inner);
  for (const part of parts) {
    const colon = part.indexOf(":");
    if (colon < 0) {
      continue;
    }
    const k = part.slice(0, colon).trim();
    const v = part.slice(colon + 1).trim();
    if (k.length > 0) {
      target.set(k, v);
    }
  }
}

type FlowSplitState = {
  depth: number;
  quote: "'" | '"' | null;
  start: number;
  parts: string[];
};

function flowSplitAtComma(state: FlowSplitState, inner: string, index: number): void {
  state.parts.push(inner.slice(state.start, index).trim());
  state.start = index + 1;
}

function flowSplitConsumeChar(state: FlowSplitState, ch: string): void {
  if (state.quote !== null) {
    if (ch === state.quote) {
      state.quote = null;
    }
    return;
  }
  if (ch === "'" || ch === '"') {
    state.quote = ch;
    return;
  }
  if (ch === "(" || ch === "{" || ch === "[") {
    state.depth += 1;
    return;
  }
  if (ch === ")" || ch === "}" || ch === "]") {
    state.depth = Math.max(0, state.depth - 1);
  }
}

function splitFlowPairs(inner: string): string[] {
  const state: FlowSplitState = { depth: 0, quote: null, start: 0, parts: [] };
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i] ?? "";
    flowSplitConsumeChar(state, ch);
    if (state.quote === null && ch === "," && state.depth === 0) {
      flowSplitAtComma(state, inner, i);
    }
  }
  const tail = inner.slice(state.start).trim();
  if (tail.length > 0) {
    state.parts.push(tail);
  }
  return state.parts;
}

export function parsePermissionsBlock(
  lines: readonly string[],
  headerLineIndex: number,
  entryIndent: number,
): Map<string, string> {
  const perms = new Map<string, string>();
  const header = lines[headerLineIndex] ?? "";
  const inline = header.split(":").slice(1).join(":").trim();
  if (inline === "{}") {
    return perms;
  }
  const indentPrefix = " ".repeat(entryIndent);
  let i = headerLineIndex + 1;
  for (; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.length === 0) {
      continue;
    }
    if (!line.startsWith(indentPrefix)) {
      break;
    }
    const trimmed = line.trim();
    const colon = trimmed.indexOf(":");
    if (colon < 0) {
      continue;
    }
    const key = trimmed.slice(0, colon).trim();
    const value = trimmed.slice(colon + 1).trim();
    perms.set(key, value);
  }
  return perms;
}

export function findPermissions(
  slice: readonly string[],
  headerIndent: number,
): Map<string, string> | null {
  const prefix = " ".repeat(headerIndent);
  for (let i = 0; i < slice.length; i++) {
    const line = slice[i] ?? "";
    if (!line.startsWith(`${prefix}permissions:`)) {
      continue;
    }
    const inline = line.slice(`${prefix}permissions:`.length).trim();
    if (inline === "{}") {
      return new Map();
    }
    if (inline.length === 0 || inline === "|" || inline === ">") {
      return parsePermissionsBlock(slice, i, headerIndent + 2);
    }
    const perms = new Map<string, string>();
    if (inline.startsWith("{")) {
      parseFlowMapping(inline, perms);
      return perms;
    }
    return new Map();
  }
  return null;
}

export function workflowPreamble(lines: readonly string[]): readonly string[] {
  const jobsIndex = lines.findIndex((line) => line === "jobs:");
  if (jobsIndex < 0) {
    return lines;
  }
  return lines.slice(0, jobsIndex);
}