/**
 * Syntax highlighting of one line of FML for the FML view (G6): comments, strings, rule names,
 * backtick identifiers and keywords. It reads lines as the generator prints them, one at a time;
 * it is not a parser (apps/web never imports the FML grammar, ADR-0008), and text it does not
 * recognize stays plain.
 */

export type TokenKind = "keyword" | "string" | "name" | "identifier" | "comment" | "text";

export interface Token {
  readonly kind: TokenKind;
  readonly text: string;
}

/** The FML keywords of the StructureMap grammar the generator writes. */
export const KEYWORDS: ReadonlySet<string> = new Set([
  "map",
  "uses",
  "alias",
  "as",
  "source",
  "target",
  "queried",
  "produced",
  "imports",
  "group",
  "extends",
  "types",
  "type",
  "then",
  "where",
  "check",
  "log",
  "default",
  "first",
  "last",
  "not_first",
  "not_last",
  "only_one",
  "share",
  "collate",
  "and",
  "or",
  "xor",
  "implies",
  "true",
  "false",
]);

/** The end of a quoted run starting at `start` (the quote), or the end of the line. */
function quotedEnd(line: string, start: number, quote: string): number {
  for (let i = start + 1; i < line.length; i++) {
    if (line[i] === "\\") i++;
    else if (line[i] === quote) return i + 1;
  }
  return line.length;
}

const WORD = /[A-Za-z_][A-Za-z0-9_]*/y;

export function highlight(line: string): Token[] {
  const tokens: Token[] = [];
  let text = "";
  const flush = () => {
    if (text !== "") tokens.push({ kind: "text", text });
    text = "";
  };
  let i = 0;
  while (i < line.length) {
    const char = line.charAt(i);
    if (char === "/" && line[i + 1] === "/") {
      flush();
      tokens.push({ kind: "comment", text: line.slice(i) });
      return tokens;
    }
    if (char === "'" || char === '"' || char === "`") {
      flush();
      const end = quotedEnd(line, i, char);
      tokens.push({
        kind: char === "'" ? "string" : char === '"' ? "name" : "identifier",
        text: line.slice(i, end),
      });
      i = end;
      continue;
    }
    WORD.lastIndex = i;
    const word = WORD.exec(line)?.[0];
    if (word !== undefined) {
      // A keyword only as a whole word, not as part of a path (`src.type`).
      if (KEYWORDS.has(word) && line[i - 1] !== "." && line[i - 1] !== "$") {
        flush();
        tokens.push({ kind: "keyword", text: word });
      } else text += word;
      i += word.length;
      continue;
    }
    text += char;
    i++;
  }
  flush();
  return tokens;
}
