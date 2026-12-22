import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Reads an HTML fixture of this folder as text. */
export function loadHtml(name: string): string {
  return readFileSync(join(import.meta.dirname, name), "utf8");
}
