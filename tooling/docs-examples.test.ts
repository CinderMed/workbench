/**
 * Docs examples live in fixtures/ and run in CI (CLAUDE.md): a code block of the documentation
 * whose title is a path under fixtures/ quotes that file. Each of its lines must be a line of the
 * file (outer spaces aside), in the same order, so an excerpt cannot drift from the files the
 * golden tests run.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const docs = join(root, "apps/docs/src/content/docs");

function pages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return pages(path);
    return /\.mdx?$/.test(entry.name) ? [path] : [];
  });
}

interface Excerpt {
  readonly page: string;
  readonly file: string;
  readonly lines: readonly string[];
}

/** The code blocks titled with a fixtures path: ```lang title="fixtures/…". */
export function excerpts(page: string, text: string): Excerpt[] {
  const found: Excerpt[] = [];
  const block = /^```[\w-]*[^\n]*\btitle="(fixtures\/[^"]+)"[^\n]*\n([\s\S]*?)^```$/gm;
  for (const match of text.matchAll(block)) {
    const [, file = "", body = ""] = match;
    found.push({ page, file, lines: body.split("\n").filter((line) => line.trim() !== "") });
  }
  return found;
}

/** The first line of the excerpt not found in order in the file, or undefined. */
export function missingLine(excerpt: readonly string[], file: string): string | undefined {
  const lines = file.split("\n").map((line) => line.trim());
  let at = 0;
  for (const line of excerpt) {
    const index = lines.indexOf(line.trim(), at);
    if (index === -1) return line;
    at = index + 1;
  }
  return undefined;
}

const all = pages(docs).flatMap((page) =>
  excerpts(relative(root, page), readFileSync(page, "utf8")),
);

describe("documentation excerpts of the fixtures", () => {
  it("finds the excerpts of the walkthroughs", () => {
    expect(all.some((e) => e.page.endsWith("guides/metastra.md"))).toBe(true);
  });

  it.each(all.map((e) => [`${e.page} → ${e.file}`, e] as const))("%s", (_, excerpt) => {
    const file = readFileSync(join(root, excerpt.file), "utf8");
    expect(missingLine(excerpt.lines, file)).toBeUndefined();
  });

  it("reports a line that is not in the file, or out of order", () => {
    expect(missingLine(["a", "c"], "a\n b\nc\n")).toBeUndefined();
    expect(missingLine(["c", "a"], "a\nb\nc\n")).toBe("a");
    expect(missingLine(["x"], "a\n")).toBe("x");
    expect(
      excerpts("p", '```csv title="fixtures/x.csv"\na,b\n\n1,2\n```\n```txt\nno\n```\n'),
    ).toEqual([{ page: "p", file: "fixtures/x.csv", lines: ["a,b", "1,2"] }]);
  });
});
