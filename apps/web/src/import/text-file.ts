/**
 * Delimited text files (CSV, TSV) for the import wizard (B1, B2, ADR-0031): decoded and split with
 * the normalizer's own reader (ADR-0010), so the preview reads the file exactly as the conversion
 * will. The encoding and delimiter proposed here are only defaults: the wizard shows them and the
 * user can change them.
 */
import { decodeInput, parseCsv } from "@cindermed/normalizer";

/** The encodings the normalization accepts (normalization.schema.json, `input.encoding`). */
/** Largest text file read: the workbench works on a dictionary or sample rows (N1). */
export const MAX_TEXT_BYTES = 50 * 1024 * 1024;

export const ENCODINGS = ["utf-8", "utf-8-bom", "windows-1252", "iso-8859-1"] as const;
export type Encoding = (typeof ENCODINGS)[number];

/** The delimiters the wizard offers. */
export const DELIMITERS = [",", ";", "\t", "|"] as const;
export type Delimiter = (typeof DELIMITERS)[number];

/** UTF-8 with or without a byte order mark when the bytes are valid UTF-8, else windows-1252. */
export function detectEncoding(bytes: Uint8Array): Encoding {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return "utf-8-bom";
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return "utf-8";
  } catch {
    return "windows-1252";
  }
}

/**
 * The delimiter that splits the first lines into the same number of fields (more than one) most
 * often; a tie goes to the file's extension (`\t` for .tsv, `,` otherwise).
 */
export function detectDelimiter(text: string, fileName: string): Delimiter {
  const sample = text
    .split(/\r\n|\n|\r/)
    .slice(0, 30)
    .join("\n");
  const preferred: Delimiter = /\.tsv$/i.test(fileName) ? "\t" : ",";
  let best: { delimiter: Delimiter; score: number } = { delimiter: preferred, score: 0 };
  for (const delimiter of [preferred, ...DELIMITERS.filter((d) => d !== preferred)]) {
    const counts = parseCsv(sample, { delimiter })
      .map((record) => record.length)
      .filter((n) => n > 1);
    if (counts.length === 0) continue;
    const frequency = new Map<number, number>();
    for (const n of counts) frequency.set(n, (frequency.get(n) ?? 0) + 1);
    const score = Math.max(...frequency.values());
    if (score > best.score) best = { delimiter, score };
  }
  return best.delimiter;
}

/** The records of a delimited text file. */
export function readDelimited(
  bytes: Uint8Array,
  settings: { readonly encoding: Encoding; readonly delimiter: Delimiter },
): string[][] {
  return parseCsv(decodeInput(bytes, settings.encoding), { delimiter: settings.delimiter });
}
