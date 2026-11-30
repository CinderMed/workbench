// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { XlsxError, columnIndex, isDateFormatCode, openWorkbook, serialToIso } from "./xlsx";

const EXCEL = resolve(import.meta.dirname, "../../../../fixtures/excel");
const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/** A workbook built by hand: one sheet, its parts as given. */
function workbook(sheetXml: string, options: { shared?: string[]; date1904?: boolean } = {}) {
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8("<Types/>"),
    "xl/workbook.xml": strToU8(
      `<workbook ${MAIN} ${REL}>${options.date1904 === true ? '<workbookPr date1904="1"/>' : ""}<sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>`,
    ),
    "xl/styles.xml": strToU8(
      `<styleSheet ${MAIN}><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;day&quot; 0.00"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>`,
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `<worksheet ${MAIN}><sheetData>${sheetXml}</sheetData></worksheet>`,
    ),
    "xl/worksheets/sheet2.xml": strToU8(
      `<worksheet ${MAIN}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>other</t></is></c></row></sheetData></worksheet>`,
    ),
  };
  if (options.shared !== undefined)
    files["xl/sharedStrings.xml"] = strToU8(
      `<sst ${MAIN}>${options.shared.map((s) => `<si>${s}</si>`).join("")}</sst>`,
    );
  return zipSync(files);
}

describe("openWorkbook (ADR-0031)", () => {
  it("reads the sheets of the Metastra dictionary and the cells of FirstOverview", () => {
    const book = openWorkbook(readFileSync(resolve(EXCEL, "Dictionary_METASTRA_FHIR_Last.xlsx")));
    expect(book.sheets).toEqual([
      "FirstOverview",
      "ValidationQueries_Sep25",
      "History of Lesion",
      "Treatment of Lesion",
      "LastOverview",
      "Sheet1",
    ]);
    const rows = book.readSheet("FirstOverview");
    expect(rows.length).toBeGreaterThan(300);
    const text = rows.flat().join("\n");
    expect(text).toContain("patient_id");
    expect(text).toContain("quest_kps");
  });

  it("reads shared and inline strings, numbers, booleans, errors, dates and gaps", () => {
    const book = openWorkbook(
      workbook(
        `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>` +
          `<row r="3"><c r="A3"><v>12.5</v></c><c r="B3" t="b"><v>1</v></c><c r="C3" t="e"><v>#N/A</v></c><c r="D3" t="inlineStr"><is><r><t>in</t></r><r><t>line</t></r></is></c></row>` +
          `<row><c s="1"><v>44986</v></c><c s="2"><v>44986.5</v></c><c s="3"><v>3</v></c><c t="str"><v>formula text</v></c></row>`,
        {
          shared: [
            "<t>name</t>",
            "<r><t>rich </t></r><r><t>text</t></r><rPh><t>phonetic</t></rPh>",
          ],
        },
      ),
    );
    expect(book.sheets).toEqual(["Data", "Other"]);
    expect(book.readSheet("Data")).toEqual([
      ["name", "", "rich text"],
      [],
      ["12.5", "TRUE", "#N/A", "inline"],
      ["2023-03-01", "2023-03-01T12:00:00", "3", "formula text"],
    ]);
    expect(book.readSheet("Other")).toEqual([["other"]]);
    expect(() => book.readSheet("Missing")).toThrow("the workbook has no sheet Missing");
  });

  it("uses the 1904 date system when the workbook says so", () => {
    const book = openWorkbook(
      workbook(`<row r="1"><c r="A1" s="1"><v>0</v></c></row>`, { date1904: true }),
    );
    expect(book.readSheet("Data")).toEqual([["1904-01-01"]]);
  });

  it("refuses a file that is not a workbook", () => {
    expect(() => openWorkbook(new Uint8Array([1, 2, 3]))).toThrow(XlsxError);
    expect(() => openWorkbook(zipSync({ "a.txt": strToU8("x") }))).toThrow(
      "the file is not an Excel workbook (.xlsx)",
    );
  });
});

describe("xlsx helpers", () => {
  it("converts serial dates in the 1900 system, with its missing 29 February", () => {
    expect(serialToIso(1, false)).toBe("1900-01-01");
    expect(serialToIso(59, false)).toBe("1900-02-28");
    expect(serialToIso(61, false)).toBe("1900-03-01");
    expect(serialToIso(45000.25, false)).toBe("2023-03-15T06:00:00");
    expect(serialToIso(-1, false)).toBeUndefined();
  });
  it("finds date formats and column letters", () => {
    expect(isDateFormatCode("dd/mm/yyyy")).toBe(true);
    expect(isDateFormatCode("[h]:mm")).toBe(true);
    expect(isDateFormatCode('"day" 0.00')).toBe(false);
    expect(isDateFormatCode("[Red]0.00")).toBe(false);
    expect(isDateFormatCode("0\\d")).toBe(false);
    expect(columnIndex("A")).toBe(0);
    expect(columnIndex("Z")).toBe(25);
    expect(columnIndex("AA")).toBe(26);
  });
});
