import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const toolingRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const countSuppressionsRelativePath = "scripts/count-suppressions.ts";
const utf8 = "utf8";
const cleanSourceSample = "export const ok = 1;\n";

function createSuppressionFixtureTree(
  prefix: string,
  baselineTotal: number,
  scriptFile: { readonly path: string; readonly content: string },
): string {
  const tempDir = mkdtempSync(join(tmpdir(), prefix));
  mkdirSync(join(tempDir, "scripts"), { recursive: true });
  for (const relative of [countSuppressionsRelativePath, "scripts/shrink-only-ratchet.ts"]) {
    cpSync(join(toolingRoot, relative), join(tempDir, relative));
  }
  writeFileSync(
    join(tempDir, "scripts/suppression-baseline.json"),
    `${JSON.stringify({ version: 1, total: baselineTotal })}\n`,
    utf8,
  );
  writeFileSync(join(tempDir, "scripts", scriptFile.path), scriptFile.content, utf8);
  return tempDir;
}

void test("countSuppressionsInText counts disable and ts-comment patterns", async () => {
  const { countSuppressionsInText } = await import("./count-suppressions.ts");
  const sample = `
// eslint-disable-next-line no-console
// oxlint-disable-line complexity
// @ts-expect-error legacy
const x = 1;
`;
  assert.equal(countSuppressionsInText(sample), 3);
});

void test("countSuppressionsInText returns zero for clean source", async () => {
  const { countSuppressionsInText } = await import("./count-suppressions.ts");
  assert.equal(countSuppressionsInText(cleanSourceSample), 0);
});

void test("assertShrinkOnly allows equal or lower counts", async () => {
  const { assertShrinkOnly } = await import("./count-suppressions.ts");
  assert.doesNotThrow(() => assertShrinkOnly(0, { version: 1, total: 0 }));
  assert.doesNotThrow(() => assertShrinkOnly(0, { version: 1, total: 1 }));
});

void test("assertShrinkOnly rejects increases", async () => {
  const { assertShrinkOnly } = await import("./count-suppressions.ts");
  assert.throws(() => assertShrinkOnly(2, { version: 1, total: 1 }), /exceeds baseline/);
});

void test("runCountSuppressionsCli fails when count exceeds baseline", async () => {
  const { runCountSuppressionsCli } = await import("./count-suppressions.ts");
  const tempDir = createSuppressionFixtureTree(
    "suppression-exceed-",
    0,
    { path: "with-suppression.ts", content: "// eslint-disable-next-line\nexport const x = 1;\n" },
  );
  const moduleUrl = new URL(`file://${join(tempDir, countSuppressionsRelativePath)}`).href;
  try {
    assert.throws(() => runCountSuppressionsCli(moduleUrl, []), /exceeds baseline/);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

void test("runCountSuppressionsCli passes at baseline", async () => {
  const { runCountSuppressionsCli } = await import("./count-suppressions.ts");
  const tempDir = createSuppressionFixtureTree(
    "suppression-pass-",
    0,
    { path: "clean.ts", content: cleanSourceSample },
  );
  const moduleUrl = new URL(`file://${join(tempDir, countSuppressionsRelativePath)}`).href;
  let output = "";
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk) => {
    output += String(chunk);
    return true;
  };
  try {
    runCountSuppressionsCli(moduleUrl, []);
    assert.match(output, /shrink-only OK/);
  } finally {
    process.stdout.write = original;
    rmSync(tempDir, { recursive: true, force: true });
  }
});

void test("count-suppressions gate on tooling tree", async () => {
  const { countSuppressions, loadBaseline } = await import("./count-suppressions.ts");
  const total = countSuppressions(toolingRoot);
  const baseline = loadBaseline(join(toolingRoot, "scripts/suppression-baseline.json"));
  assert.ok(total <= baseline.total);
});