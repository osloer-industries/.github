import { readFileSync } from "node:fs";

/** Read a UTF-8 file or terminate the process with a GitHub Actions error annotation. */
export function readRequiredFile(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    console.error(`::error::Could not read ${path}`);
    process.exit(1);
    throw new Error(`Could not read ${path}`);
  }
}