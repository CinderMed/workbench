import { describe, expect, it } from "vitest";
import { inferColumn } from "./infer";
import {
  type Draft,
  buildSource,
  columnDrafts,
  columnLetter,
  draftIssues,
  fileColumns,
  proposedName,
} from "./source-draft";
import { detectDelimiter, detectEncoding, readDelimited } from "./text-file";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("delimited text files (B1, B2)", () => {
  it("proposes the encoding: UTF-8 with or without a byte order mark, else windows-1252", () => {
    expect(detectEncoding(bytes("età"))).toBe("utf-8");
    expect(detectEncoding(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe("utf-8-bom");
    expect(detectEncoding(new Uint8Array([0x65, 0x74, 0xe0]))).toBe("windows-1252");
  });

  it("proposes the delimiter that splits the lines evenly", () => {
    expect(detectDelimiter("a;b;c\n1;2,5;3\n4;5;6", "x.csv")).toBe(";");
    expect(detectDelimiter("a,b\n1,2", "x.csv")).toBe(",");
    expect(detectDelimiter("a\tb\n1\t2", "x.txt")).toBe("\t");
    expect(detectDelimiter("one column\nvalue", "x.tsv")).toBe("\t");
    expect(detectDelimiter("a|b|c\n1|2|3", "x.csv")).toBe("|");
  });

  it("reads quoted fields with delimiters and line breaks, in the encoding chosen", () => {
    const text = 'id;note\n1;"two\nlines; and a ""quote"""\n';
    expect(readDelimited(bytes(text), { encoding: "utf-8", delimiter: ";" })).toEqual([
      ["id", "note"],
      ["1", 'two\nlines; and a "quote"'],
    ]);
    expect(
      readDelimited(new Uint8Array([0x65, 0x74, 0xe0]), {
        encoding: "windows-1252",
        delimiter: ",",
      }),
    ).toEqual([["età"]]);
  });
});

describe("inferColumn", () => {
  it("infers types the normalization accepts for every value", () => {
    expect(inferColumn(["1", "-20", ""])).toEqual({ dataType: "integer" });
    expect(inferColumn(["007", "12"])).toEqual({ dataType: "string" });
    expect(inferColumn(["1.5", "2"])).toEqual({ dataType: "decimal" });
    expect(inferColumn(["11,20", "3"])).toEqual({ dataType: "decimal", decimalSeparator: "," });
    expect(inferColumn(["Yes", "no"])).toEqual({ dataType: "boolean" });
    expect(inferColumn(["0", "1"])).toEqual({ dataType: "integer" });
    expect(inferColumn(["2023-03-01"])).toEqual({ dataType: "date" });
    expect(inferColumn(["25/03/2023", "01/04/2023"])).toEqual({
      dataType: "date",
      dateFormat: "dd/MM/yyyy",
    });
    expect(inferColumn(["03/25/2023"])).toEqual({ dataType: "date", dateFormat: "MM/dd/yyyy" });
    expect(inferColumn(["01/04/2023"])).toEqual({
      dataType: "date",
      dateFormat: "dd/MM/yyyy",
      ambiguousDate: true,
    });
    expect(inferColumn(["2023-03-01T08:30:00"])).toEqual({ dataType: "dateTime" });
    expect(inferColumn(["01/03/2023 08:30"])).toEqual({
      dataType: "dateTime",
      dateFormat: "dd/MM/yyyy HH:mm",
    });
    expect(inferColumn(["31/02/2023"])).toEqual({ dataType: "string" });
    expect(inferColumn(["2023-03-01", "2023-03-01T08:30:00"])).toEqual({ dataType: "string" });
    expect(inferColumn([" ", ""])).toEqual({ dataType: "string", empty: true });
  });
});

describe("source draft", () => {
  const rows = [
    ["Study export"],
    ["patient_id", " visit date ", "weight\n(kg)", "", "patient_id", ""],
    ["", "", "kg", "", "", ""],
    ["P1", "25/03/2023", "70,5", "x", "P1", ""],
    ["P2", "01/04/2023", "80", "", "P2", ""],
    [],
    ["", ""],
  ];

  it("reads the header row, skips the rows asked, and leaves out unused cells", () => {
    const { columns, rowCount } = fileColumns(rows, { headerRow: 2, skipRows: 1 });
    expect(rowCount).toBe(2);
    expect(columns.map((c) => [c.letter, c.header, c.values])).toEqual([
      ["A", "patient_id", ["P1", "P2"]],
      ["B", " visit date ", ["25/03/2023", "01/04/2023"]],
      ["C", "weight\n(kg)", ["70,5", "80"]],
      ["D", "", ["x", ""]],
      ["E", "patient_id", ["P1", "P2"]],
    ]);
    expect(columnLetter(27)).toBe("AB");
    expect(proposedName("  a \n b ")).toBe("a b");
  });

  it("reports what blocks the import and what deserves a look", () => {
    const columns = columnDrafts(fileColumns(rows, { headerRow: 2, skipRows: 1 }).columns);
    expect(columns.map((c) => [c.name, c.dataType, c.included])).toEqual([
      ["patient_id", "string", true],
      ["visit date", "date", true],
      ["weight (kg)", "decimal", true],
      ["", "string", false],
      ["patient_id", "string", true],
    ]);
    const draft: Draft = { tableName: "Visits", timeZone: "", columns };
    expect(draftIssues(draft, ["Visits"])).toEqual([
      { severity: "error", code: "tableNameTaken" },
      { severity: "error", code: "nameDuplicate", letter: "A" },
      { severity: "warning", code: "nameChanged", letter: "B" },
      { severity: "warning", code: "nameChanged", letter: "C" },
      { severity: "warning", code: "headerMissing", letter: "D" },
      { severity: "error", code: "nameDuplicate", letter: "E" },
    ]);
    const fixed: Draft = {
      ...draft,
      tableName: " ",
      columns: columns.map((c) => (c.letter === "E" ? { ...c, name: "patient_id_2" } : c)),
    };
    expect(draftIssues(fixed, []).filter((i) => i.severity === "error")).toEqual([
      { severity: "error", code: "tableNameMissing" },
    ]);
    expect(
      draftIssues(
        { ...fixed, tableName: "T", columns: columns.map((c) => ({ ...c, included: false })) },
        [],
      ),
    ).toContainEqual({ severity: "error", code: "noColumns" });
    const [first] = columns;
    if (first === undefined) throw new Error("no column");
    expect(
      draftIssues({ ...fixed, tableName: "T", columns: [{ ...first, name: "a\nb" }] }, []),
    ).toContainEqual({ severity: "error", code: "nameInvalid", letter: "A" });
  });

  it("flags a date format that could be read either way", () => {
    const columns = columnDrafts([{ letter: "A", header: "day", values: ["01/04/2023"] }]);
    expect(draftIssues({ tableName: "T", timeZone: "", columns }, [])).toEqual([
      { severity: "warning", code: "dateAmbiguous", letter: "A" },
    ]);
  });

  it("asks a time zone for date-times with a time", () => {
    const columns = columnDrafts([{ letter: "A", header: "at", values: ["2023-03-01T08:30:00"] }]);
    const draft: Draft = { tableName: "Events", timeZone: "", columns };
    expect(draftIssues(draft, [])).toEqual([{ severity: "error", code: "timeZoneMissing" }]);
    expect(draftIssues({ ...draft, timeZone: "Mars/Base" }, [])).toEqual([
      { severity: "error", code: "timeZoneUnknown" },
    ]);
    expect(draftIssues({ ...draft, timeZone: "Europe/Rome" }, [])).toEqual([]);
  });

  it("builds the table: names, original headers, types and formats, never a value", () => {
    const columns = columnDrafts(fileColumns(rows, { headerRow: 2, skipRows: 1 }).columns).map(
      (c) =>
        c.letter === "E"
          ? { ...c, included: false }
          : c.letter === "A"
            ? { ...c, dataType: "categorical" as const }
            : c,
    );
    let n = 0;
    const source = buildSource(
      { tableName: " Visits ", timeZone: "", columns },
      { fileName: "visits.csv", encoding: "utf-8", delimiter: ";", headerRow: 2, skipRows: 1 },
      (kind) => `${kind}_${String((n += 1)).padStart(6, "0")}`,
      new Date("2026-11-30T12:00:00Z"),
    );
    expect(source).toEqual({
      id: "source_000001",
      name: "Visits",
      import: {
        fileName: "visits.csv",
        fileKind: "data",
        delimiter: ";",
        encoding: "utf-8",
        headerRow: 2,
        skipRows: 1,
        importedAt: "2026-11-30T12:00:00.000Z",
      },
      columns: [
        { id: "column_000002", name: "patient_id", order: 0, dataType: "categorical" },
        {
          id: "column_000003",
          name: "visit date",
          originalName: " visit date ",
          order: 1,
          dataType: "date",
          dateFormat: "dd/MM/yyyy",
        },
        {
          id: "column_000004",
          name: "weight (kg)",
          originalName: "weight\n(kg)",
          order: 2,
          dataType: "decimal",
          decimalSeparator: ",",
        },
      ],
    });
    expect(JSON.stringify(source)).not.toContain("P1");
    expect(JSON.stringify(source)).not.toContain("70,5");
  });
});
