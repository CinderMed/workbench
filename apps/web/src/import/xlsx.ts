/**
 * A small reader of Excel workbooks (.xlsx, Office Open XML SpreadsheetML), on fflate and the
 * browser's DOMParser (ADR-0031). It reads what the import wizard needs: the sheet names, and the
 * text of each cell of one sheet. Shared and inline strings, numbers, booleans, errors and
 * formula results are read as Excel stores them; a number with a date format becomes an ISO date
 * (`2023-03-01`) or date and time (`2023-03-01T08:30:00`). Formatting, formulas, merged cells and
 * everything else is ignored. The file never leaves the browser.
 */
import { unzipSync } from "fflate";

/** Largest uncompressed part read, and total: a workbook is refused above them (zip bombs). */
export const XLSX_LIMITS = { maxPartBytes: 100 * 1024 * 1024, maxTotalBytes: 200 * 1024 * 1024 };

/** The workbook cannot be read. */
export class XlsxError extends Error {
  override readonly name = "XlsxError";
}

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** Built-in number formats that show a date or a time (ECMA-376, 18.8.30, and common locales). */
const DATE_FORMAT_IDS: ReadonlySet<number> = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51,
  52, 53, 54, 55, 56, 57, 58,
]);

/** Whether a custom format code shows a date or time: d, m, y, h or s outside quotes and brackets. */
export function isDateFormatCode(code: string): boolean {
  let inQuotes = false;
  let inBrackets = false;
  for (let i = 0; i < code.length; i += 1) {
    const ch = code.charAt(i);
    if (ch === "\\" || ch === "_" || ch === "*") {
      i += 1; // The next character is shown as it is.
      continue;
    }
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === "[") inBrackets = true;
    else if (!inQuotes && ch === "]") inBrackets = false;
    else if (!inQuotes && !inBrackets && "dmyhsDMYHS".includes(ch)) return true;
  }
  return false;
}

/** The index (0-based) of a column from its letters: `A` → 0, `AA` → 26. */
export function columnIndex(letters: string): number {
  let index = 0;
  for (const ch of letters.toUpperCase()) index = index * 26 + (ch.charCodeAt(0) - 64);
  return index - 1;
}

const pad = (n: number, length = 2) => String(n).padStart(length, "0");

/**
 * An Excel serial date as ISO text. The 1900 system counts 1900-02-29, a day that does not exist,
 * so serials from 61 on are one day ahead; the 1904 system starts on 1904-01-01.
 */
export function serialToIso(serial: number, date1904: boolean): string | undefined {
  if (!Number.isFinite(serial) || serial < 0) return undefined;
  const days = Math.floor(serial);
  const seconds = Math.round((serial - days) * 86_400);
  const epoch = date1904
    ? Date.UTC(1904, 0, 1)
    : days >= 61
      ? Date.UTC(1899, 11, 30)
      : Date.UTC(1899, 11, 31);
  const date = new Date(epoch + days * 86_400_000 + seconds * 1000);
  const day = `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  if (seconds === 0) return day;
  return `${day}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

function parseXml(text: string, part: string): Document {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0)
    throw new XlsxError(`${part} is not well-formed XML`);
  return doc;
}

/** The text of an element's `t` descendants, phonetic runs left out (a shared or inline string). */
function stringText(element: Element): string {
  let text = "";
  for (const t of Array.from(element.getElementsByTagNameNS(MAIN, "t"))) {
    if (t.parentElement?.localName === "rPh") continue;
    text += t.textContent;
  }
  return text;
}

/** An opened workbook: its sheets by name, read one at a time. */
export interface Workbook {
  readonly sheets: readonly string[];
  /** The cells of a sheet as rows of text; empty cells are `""`, rows keep their position. */
  readSheet(name: string): string[][];
}

/** Opens a workbook. Throws `XlsxError` when the file is not a readable .xlsx. */
export function openWorkbook(bytes: Uint8Array): Workbook {
  const read = (wanted: (name: string) => boolean): Record<string, Uint8Array> => {
    let total = 0;
    try {
      return unzipSync(bytes, {
        filter: (file) => {
          if (!wanted(file.name)) return false;
          total += file.originalSize;
          if (file.originalSize > XLSX_LIMITS.maxPartBytes || total > XLSX_LIMITS.maxTotalBytes)
            throw new XlsxError("the workbook is too large once uncompressed");
          return true;
        },
      });
    } catch (error) {
      if (error instanceof XlsxError) throw error;
      throw new XlsxError("the file is not an Excel workbook (.xlsx)");
    }
  };
  const decoder = new TextDecoder("utf-8");
  const parts = read((name) =>
    [
      "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/sharedStrings.xml",
      "xl/styles.xml",
    ].includes(name),
  );
  const text = (name: string) => {
    const part = parts[name];
    return part === undefined ? undefined : decoder.decode(part);
  };
  const workbookXml = text("xl/workbook.xml");
  const relsXml = text("xl/_rels/workbook.xml.rels");
  if (workbookXml === undefined || relsXml === undefined)
    throw new XlsxError("the file is not an Excel workbook (.xlsx)");
  const workbook = parseXml(workbookXml, "xl/workbook.xml");
  const date1904 = ["1", "true"].includes(
    workbook.getElementsByTagNameNS(MAIN, "workbookPr")[0]?.getAttribute("date1904") ?? "",
  );

  // Sheet name → part, through the workbook's relationships.
  const targets = new Map<string, string>();
  for (const rel of Array.from(
    parseXml(relsXml, "xl/_rels/workbook.xml.rels").documentElement.children,
  )) {
    const id = rel.getAttribute("Id");
    const target = rel.getAttribute("Target");
    if (id === null || target === null) continue;
    targets.set(id, target.startsWith("/") ? target.slice(1) : `xl/${target}`);
  }
  const sheetParts = new Map<string, string>();
  for (const sheet of Array.from(workbook.getElementsByTagNameNS(MAIN, "sheet"))) {
    const name = sheet.getAttribute("name");
    const part = targets.get(sheet.getAttributeNS(REL, "id") ?? "");
    if (name !== null && part !== undefined) sheetParts.set(name, part);
  }

  const sharedXml = text("xl/sharedStrings.xml");
  const shared =
    sharedXml === undefined
      ? []
      : Array.from(
          parseXml(sharedXml, "xl/sharedStrings.xml").getElementsByTagNameNS(MAIN, "si"),
        ).map(stringText);

  // Style index → whether its number format shows a date.
  const stylesXml = text("xl/styles.xml");
  const dateStyles: boolean[] = [];
  if (stylesXml !== undefined) {
    const styles = parseXml(stylesXml, "xl/styles.xml");
    const custom = new Map<number, string>();
    for (const format of Array.from(styles.getElementsByTagNameNS(MAIN, "numFmt")))
      custom.set(Number(format.getAttribute("numFmtId")), format.getAttribute("formatCode") ?? "");
    const cellXfs = styles.getElementsByTagNameNS(MAIN, "cellXfs")[0];
    for (const xf of Array.from(cellXfs?.getElementsByTagNameNS(MAIN, "xf") ?? [])) {
      const id = Number(xf.getAttribute("numFmtId") ?? "0");
      const code = custom.get(id);
      dateStyles.push(code === undefined ? DATE_FORMAT_IDS.has(id) : isDateFormatCode(code));
    }
  }

  const cellText = (cell: Element): string => {
    const type = cell.getAttribute("t") ?? "n";
    const value = cell.getElementsByTagNameNS(MAIN, "v")[0]?.textContent ?? "";
    switch (type) {
      case "s":
        return shared[Number(value)] ?? "";
      case "inlineStr": {
        const inline = cell.getElementsByTagNameNS(MAIN, "is")[0];
        return inline === undefined ? "" : stringText(inline);
      }
      case "b":
        return value === "1" ? "TRUE" : value === "0" ? "FALSE" : value;
      case "n": {
        if (value === "") return "";
        if (dateStyles[Number(cell.getAttribute("s") ?? "0")] === true)
          return serialToIso(Number(value), date1904) ?? value;
        return value;
      }
      default:
        // `str` (formula text), `e` (error such as #N/A), `d` (ISO date): the stored text.
        return value;
    }
  };

  return {
    sheets: [...sheetParts.keys()],
    readSheet(name) {
      const part = sheetParts.get(name);
      if (part === undefined) throw new XlsxError(`the workbook has no sheet ${name}`);
      const xml = read((file) => file === part)[part];
      if (xml === undefined) throw new XlsxError(`the sheet ${name} is missing from the workbook`);
      const sheet = parseXml(decoder.decode(xml), part);
      const rows: string[][] = [];
      let nextRow = 0;
      for (const row of Array.from(sheet.getElementsByTagNameNS(MAIN, "row"))) {
        const r = Number(row.getAttribute("r") ?? "0");
        const index = r > 0 ? r - 1 : nextRow;
        nextRow = index + 1;
        const cells: string[] = [];
        let nextColumn = 0;
        for (const cell of Array.from(row.getElementsByTagNameNS(MAIN, "c"))) {
          const reference = /^([A-Za-z]{1,3})\d*$/.exec(cell.getAttribute("r") ?? "");
          const column = reference?.[1] === undefined ? nextColumn : columnIndex(reference[1]);
          nextColumn = column + 1;
          const value = cellText(cell);
          while (cells.length < column) cells.push("");
          cells[column] = value;
        }
        while (rows.length < index) rows.push([]);
        rows[index] = cells;
      }
      return rows;
    },
  };
}
