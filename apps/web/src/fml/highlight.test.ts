import { describe, expect, it } from "vitest";
import { highlight } from "./highlight";

const kinds = (line: string) => highlight(line).map((t) => [t.kind, t.text]);

describe("FML highlighting (G6)", () => {
  it("marks keywords, strings, rule names and identifiers, and keeps the text whole", () => {
    const line =
      "  src.sex as v -> tgt.gender = translate(v, 'http://x/ConceptMap/sex', 'code') \"R-003\";";
    expect(
      highlight(line)
        .map((t) => t.text)
        .join(""),
    ).toBe(line);
    expect(kinds(line)).toEqual([
      ["text", "  src.sex "],
      ["keyword", "as"],
      ["text", " v -> tgt.gender = translate(v, "],
      ["string", "'http://x/ConceptMap/sex'"],
      ["text", ", "],
      ["string", "'code'"],
      ["text", ") "],
      ["name", '"R-003"'],
      ["text", ";"],
    ]);
    expect(kinds('map "http://x/StructureMap/A" = `A`')).toEqual([
      ["keyword", "map"],
      ["text", " "],
      ["name", '"http://x/StructureMap/A"'],
      ["text", " = "],
      ["identifier", "`A`"],
    ]);
  });

  it("reads a comment to the end of the line, but not inside a string", () => {
    expect(kinds("  // Patient[0] · patient — always")).toEqual([
      ["text", "  "],
      ["comment", "// Patient[0] · patient — always"],
    ]);
    expect(kinds("x = 'http://a' // end")).toEqual([
      ["text", "x = "],
      ["string", "'http://a'"],
      ["text", " "],
      ["comment", "// end"],
    ]);
  });

  it("keeps escaped quotes inside a string, and words in paths as text", () => {
    expect(kinds("v = 'l\\'anca'")).toEqual([
      ["text", "v = "],
      ["string", "'l\\'anca'"],
    ]);
    expect(kinds("src.type as t where $this.first")).toEqual([
      ["text", "src.type "],
      ["keyword", "as"],
      ["text", " t "],
      ["keyword", "where"],
      ["text", " $this.first"],
    ]);
  });

  it("closes an unterminated string at the end of the line", () => {
    expect(kinds("x = 'open")).toEqual([
      ["text", "x = "],
      ["string", "'open"],
    ]);
  });
});
