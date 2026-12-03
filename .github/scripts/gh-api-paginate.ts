/**
 * Parse GitHub CLI `gh api --paginate --slurp` output (array of per-page JSON bodies).
 */

export function parseGhApiSlurpStdout(stdout: string): unknown[] {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) {
    return [];
  }
  const parsed = JSON.parse(trimmed) as unknown;
  if (!Array.isArray(parsed)) {
    return [parsed];
  }
  return parsed;
}

export function flattenCheckRunsFromSlurpPages(
  pages: { check_runs?: { name?: string; status?: string; conclusion?: string | null }[] }[],
): { name?: string; status?: string; conclusion?: string | null }[] {
  const runs: { name?: string; status?: string; conclusion?: string | null }[] = [];
  for (const page of pages) {
    if (Array.isArray(page.check_runs)) {
      runs.push(...page.check_runs);
    }
  }
  return runs;
}