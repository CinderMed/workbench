import type { Column } from "@cindermed/model";
import { describe, expect, it } from "vitest";
import {
  addValues,
  cleanColumn,
  columnIssues,
  dateFormatValid,
  parsePastedValues,
  withType,
} from "./column-edit";

const base: Column = { id: "col_x", name: "x", dataType: "string" };

describe("column editing (B4, B5)", () => {
  it("keeps only the fields of the new type", () => {
    const date = withType(
      { ...base, dataType: "dateTime", dateFormat: "dd/MM/yyyy HH:mm", timeZone: "Europe/Rome" },
      "date",
    );
    expect(date).toEqual({ ...base, dataType: "date", dateFormat: "dd/MM/yyyy HH:mm" });
    expect(withType(date, "decimal")).toEqual({ ...base, dataType: "decimal" });
    const multiple = withType({ ...base, allowedValues: [{ code: "1" }] }, "multipleChoice", ";");
    expect(multiple).toMatchObject({
      dataType: "multipleChoice",
      multiValue: { encoding: "delimited", separator: ";" },
    });
    expect(withType(multiple, "multipleChoice").multiValue).toEqual({
      encoding: "delimited",
      separator: ";",
    });
    expect(withType(multiple, "categorical")).toEqual({
      ...base,
      dataType: "categorical",
      allowedValues: [{ code: "1" }],
    });
  });

  it("reads pasted values: `1, yes | 0, no`, lines, tabs and codes alone", () => {
    expect(parsePastedValues("1, yes | 0, no")).toEqual([
      { code: "1", label: "yes" },
      { code: "0", label: "no" },
    ]);
    expect(parsePastedValues("A\tActive, still\nB\n\n| C ,")).toEqual([
      { code: "A", label: "Active, still" },
      { code: "B" },
      { code: "C" },
    ]);
    expect(parsePastedValues(" | ")).toEqual([]);
  });

  it("adds pasted values, relabelling codes already there", () => {
    expect(
      addValues(
        [{ code: "1", label: "Yes", description: "kept" }],
        [{ code: "1", label: "yes" }, { code: "9" }],
      ),
    ).toEqual([{ code: "1", label: "yes", description: "kept" }, { code: "9" }]);
  });

  it("reports what stops a column from being saved", () => {
    expect(columnIssues(base)).toEqual([]);
    expect(columnIssues({ ...base, name: " x" })).toEqual(["nameInvalid"]);
    expect(columnIssues({ ...base, dataType: "date", dateFormat: "dd/MM/yyyy HH:mm" })).toEqual([
      "dateFormatInvalid",
    ]);
    expect(columnIssues({ ...base, dataType: "dateTime", timeZone: "Mars/Base" })).toEqual([
      "timeZoneUnknown",
    ]);
    expect(
      columnIssues({
        ...base,
        dataType: "multipleChoice",
        multiValue: { encoding: "delimited", separator: "" },
      }),
    ).toEqual(["separatorMissing"]);
    expect(
      columnIssues({ ...base, allowedValues: [{ code: "" }, { code: "a" }, { code: "a" }] }),
    ).toEqual(["valueCodeMissing", "valueCodeRepeated"]);
    expect(dateFormatValid("MM/yyyy", "date")).toBe(true);
    expect(dateFormatValid("dd/MM", "date")).toBe(false);
  });

  it("drops empty texts and lists before saving", () => {
    expect(
      cleanColumn({
        ...base,
        label: " ",
        description: "",
        sectionId: "",
        missingValues: [],
        allowedValues: [{ code: "1", label: "", description: " " }],
      }),
    ).toEqual({ ...base, allowedValues: [{ code: "1" }] });
    expect(cleanColumn({ ...base, allowedValues: [] })).toEqual(base);
  });
});
