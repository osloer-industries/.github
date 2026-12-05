import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const toolingRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const oxlintConfig = join(toolingRoot, ".oxlintrc.json");
const oxlintExecutable = join(toolingRoot, "node_modules", ".bin", "oxlint");

type CommandResult = {
  status: number;
  output: string;
};

function execCommand(command: string, args: readonly string[], cwd: string): CommandResult {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  return {
    status: result.status ?? 1,
    output: `${stdout}${stderr}`,
  };
}

function outputContainsRuleId(output: string, ruleId: string): boolean {
  if (output.includes(ruleId)) {
    return true;
  }
  const slash = ruleId.indexOf("/");
  if (slash === -1) {
    return output.includes(`(${ruleId})`) || output.includes(ruleId);
  }
  const plugin = ruleId.slice(0, slash);
  const rule = ruleId.slice(slash + 1);
  return output.includes(`${plugin}(${rule})`);
}

function assertLintReportsRule(result: CommandResult, expectedRuleId: string): void {
  assert.equal(result.status, 1, `expected exit 1 (findings), got ${result.status}\n${result.output}`);
  assert.equal(
    outputContainsRuleId(result.output, expectedRuleId),
    true,
    `expected rule ${expectedRuleId} in output:\n${result.output}`,
  );
}

function runOxlintOnFile(filePath: string): CommandResult {
  return execCommand(oxlintExecutable, ["-c", oxlintConfig, filePath], toolingRoot);
}

function writeTempOxlintSource(source: string, fileName: string): { filePath: string; cleanup: () => void } {
  const tempDir = mkdtempSync(join(tmpdir(), "gate-self-ox-"));
  const filePath = join(tempDir, fileName);
  writeFileSync(filePath, source, "utf8");
  return {
    filePath,
    cleanup: () => {
      rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

void test("treats exit 0 (no findings) as a failed canary expectation", () => {
  const { filePath, cleanup } = writeTempOxlintSource(
    "export function add(a: number, b: number): number {\n  return a + b;\n}\n",
    "clean.ts",
  );
  try {
    const result = runOxlintOnFile(filePath);
    assert.equal(result.status, 0);
    assert.throws(
      () => assertLintReportsRule(result, "typescript/no-explicit-any"),
      /expected exit 1 \(findings\), got 0/,
    );
  } finally {
    cleanup();
  }
});

const consistentTypeAssertionsRule = "typescript/consistent-type-assertions";

const oxlintCanaryCases = [
  ["explicit any", "export const value: any = 1;\n", "any.ts", "typescript/no-explicit-any"],
  [
    "ts-ignore",
    "// @ts-ignore\nexport const value: unknown = 1;\n",
    "ts-ignore.ts",
    "typescript/ban-ts-comment",
  ],
  [
    "non-null assertion",
    "declare const maybe: string | undefined;\nexport const forced = maybe!;\n",
    "non-null.ts",
    "typescript/no-non-null-assertion",
  ],
  [
    "blanket eslint-disable",
    "/* eslint-disable */\nexport const value: any = 1;\n",
    "eslint-disable.ts",
    "unicorn/no-abusive-eslint-disable",
  ],
  [
    "empty catch",
    'export function swallow(): void {\n  try {\n    throw new Error("fail");\n  } catch {}\n}\n',
    "empty-catch.ts",
    "no-empty",
  ],
  ["upcast as", 'export const widened = "x" as string;\n', "as-upcast.ts", consistentTypeAssertionsRule],
  [
    "double cast",
    'export const forced = ("s" as unknown) as number;\n',
    "as-double.ts",
    consistentTypeAssertionsRule,
  ],
  [
    "angle-bracket assertion",
    "declare const raw: unknown;\nexport const text = <string>raw;\n",
    "as-angle.ts",
    consistentTypeAssertionsRule,
  ],
  [
    "ts-expect-error with description",
    '// @ts-expect-error intentionally wrong for this canary\nexport const value: number = "a";\n',
    "ts-expect-error.ts",
    "typescript/ban-ts-comment",
  ],
  [
    "definite-assignment field",
    "export class Holder {\n  value!: number;\n}\n",
    "definite-field.ts",
    "osloer/no-definite-assignment",
  ],
  [
    "definite-assignment variable",
    'let later!: string;\nlater = "a";\nexport { later };\n',
    "definite-variable.ts",
    "osloer/no-definite-assignment",
  ],
] as const;

for (const [label, source, fileName, ruleId] of oxlintCanaryCases) {
  void test(`rejects ${label} with rule ${ruleId}`, () => {
    const { filePath, cleanup } = writeTempOxlintSource(source, fileName);
    try {
      assertLintReportsRule(runOxlintOnFile(filePath), ruleId);
    } finally {
      cleanup();
    }
  });
}

void test("auto-discovers the TypeScript dependency-cruiser config under .github", () => {
  assert.equal(existsSync(join(toolingRoot, ".dependency-cruiser.ts")), true);
  assert.equal(existsSync(join(toolingRoot, ".dependency-cruiser.cjs")), false);
});

void test("allows as const and satisfies under the blanket assertion ban", () => {
  const { filePath, cleanup } = writeTempOxlintSource(
    'export const modes = ["a", "b"] as const;\nexport const config = { port: 1 } satisfies { port: number };\n',
    "allowed-constructs.ts",
  );
  try {
    const result = runOxlintOnFile(filePath);
    assert.equal(result.status, 0, result.output);
  } finally {
    cleanup();
  }
});