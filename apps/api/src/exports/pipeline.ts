/**
 * The export and verification pipeline of the API (specification, "Export and verification
 * pipeline"; G7, G10, H1, H3), without the routes: a project file and its FHIR definitions in,
 * validation results, a verification summary or the bytes of a download out. No database here,
 * so the pipeline is tested on the fixture projects without one.
 *
 * The FHIR definitions are the project's compact definition index (ADR-0013, ADR-0030), opened
 * from its manifest with only the documents the project needs, as the browser opens it: the API
 * and the grid report the same results.
 */
import {
  type LineRule,
  deterministicZip,
  exportPackage,
  mappingTables,
  toCsv,
  toXlsx,
} from "@cindermed/export";
import {
  FhirDefinitions,
  type IndexFetch,
  loadProjectDefinitions,
  validateFhir,
} from "@cindermed/fhir-defs";
import {
  type ProjectFile,
  type ValidationResult,
  serializeProject,
  validateProject,
} from "@cindermed/model";

/** Where the definitions of a project come from: the index manifest and its documents. */
export interface IndexSource {
  /** `index.json`, parsed. */
  readonly manifest: unknown;
  readonly fetch: IndexFetch;
}

/** The definitions a project needs, opened from its index; a message when they cannot be used. */
export async function projectDefinitions(
  project: ProjectFile,
  source: IndexSource,
): Promise<FhirDefinitions | { readonly message: string }> {
  const opened = FhirDefinitions.open(source.manifest);
  if (!opened.ok)
    return { message: opened.issues.map((i) => i.message).join("; ") || "unreadable index" };
  const defs = opened.value;
  if (defs.fhirVersion !== project.project.fhirVersion)
    return {
      message: `the index is for FHIR ${defs.fhirVersion}, the project for ${project.project.fhirVersion}`,
    };
  await loadProjectDefinitions(project, defs, source.fetch);
  return defs;
}

/** The outcome of the FHIR level of validation. */
export type FhirCheck =
  | { readonly kind: "checked"; readonly fhirVersion: string }
  /** Schema errors: the other levels did not run. */
  | { readonly kind: "notRun" }
  | { readonly kind: "unavailable"; readonly message: string };

export interface Issues {
  /** Every result: schema, integrity, quality and FHIR level. */
  readonly results: ValidationResult[];
  readonly fhir: FhirCheck;
  readonly errors: number;
  readonly warnings: number;
}

const count = (results: readonly ValidationResult[], severity: ValidationResult["severity"]) =>
  results.filter((r) => r.severity === severity).length;

function issuesOf(results: ValidationResult[], fhir: FhirCheck): Issues {
  return {
    results,
    fhir,
    errors: count(results, "error"),
    warnings: count(results, "warning"),
  };
}

/**
 * Full validation (`GET /projects/{p}/issues`): the same levels as the grid and `cindermed
 * validate`. The FHIR level runs only on a schema-valid project.
 */
export async function fullValidation(
  project: ProjectFile,
  definitions: () => Promise<FhirDefinitions | { readonly message: string }>,
): Promise<Issues> {
  const results = validateProject(project);
  if (results.some((r) => r.code === "SCHEMA_VIOLATION"))
    return issuesOf(results, { kind: "notRun" });
  const defs = await definitions();
  if (!(defs instanceof FhirDefinitions))
    return issuesOf(results, { kind: "unavailable", message: defs.message });
  return issuesOf([...results, ...validateFhir(project, defs)], {
    kind: "checked",
    fhirVersion: defs.fhirVersion,
  });
}

/** Who writes the package: the API, with its version. */
export interface Writer {
  readonly name: string;
  readonly version: string;
}

export interface PackageRequest {
  readonly createdAt: string;
  readonly packageVersion?: string;
  readonly writer: Writer;
}

/** A file to download. */
export interface Download {
  readonly fileName: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

/** One table of a verified project. */
/** Consecutive lines of a map in one rule (1-based, inclusive), and the mapping row of the rule. */
export interface RuleSpan {
  readonly from: number;
  readonly to: number;
  readonly rule: string;
  readonly mappingId?: string;
}

/** The lines of a map grouped into spans of the same innermost rule. */
export function ruleSpans(lines: readonly (LineRule | null)[]): RuleSpan[] {
  const spans: RuleSpan[] = [];
  lines.forEach((line, index) => {
    if (line === null) return;
    const last = spans.at(-1);
    if (last?.rule === line.rule && last.to === index) {
      spans[spans.length - 1] = { ...last, to: index + 1 };
      return;
    }
    spans.push({
      from: index + 1,
      to: index + 1,
      rule: line.rule,
      ...(line.mappingId === undefined ? {} : { mappingId: line.mappingId }),
    });
  });
  return spans;
}

export interface VerifiedTable {
  readonly source: string;
  readonly fml: string;
  /** Which lines of `fml` each rule and mapping row wrote (the FML view, G6). */
  readonly rules: readonly RuleSpan[];
  /** The roles the table's map creates, as `Type[n] · label`. */
  readonly creates: readonly string[];
}

export type Verification =
  | {
      readonly ok: true;
      readonly package: { readonly name: string; readonly version: string };
      readonly tables: readonly VerifiedTable[];
      readonly grammar: { readonly commit: string; readonly result: "passed" };
      /** Quality warnings: they do not block the export. */
      readonly results: ValidationResult[];
    }
  | { readonly ok: false; readonly results: ValidationResult[] };

type Built =
  | { readonly ok: true; readonly result: Extract<ReturnType<typeof exportPackage>, { ok: true }> }
  | { readonly ok: false; readonly results: ValidationResult[] };

function build(project: ProjectFile, defs: FhirDefinitions, request: PackageRequest): Built {
  const result = exportPackage(serializeProject(project), {
    definitions: defs,
    createdAt: request.createdAt,
    ...(request.packageVersion === undefined ? {} : { packageVersion: request.packageVersion }),
    generator: { name: request.writer.name, version: request.writer.version },
  });
  return result.ok ? { ok: true, result } : { ok: false, results: result.results };
}

/**
 * FML generation and verification without a download (`POST /projects/{p}/verify`, G10): the
 * whole export pipeline runs, so verification blocks exactly what the export blocks.
 */
export function verify(
  project: ProjectFile,
  defs: FhirDefinitions,
  request: PackageRequest,
): Verification {
  const built = build(project, defs, request);
  if (!built.ok) return built;
  const { manifest } = built.result;
  const decoder = new TextDecoder();
  return {
    ok: true,
    package: { name: manifest.package.name, version: manifest.package.version },
    tables: manifest.tables.map((t) => ({
      source: t.source,
      fml: decoder.decode(built.result.files.get(t.structureMap.fml)),
      rules: ruleSpans(built.result.lines.get(t.structureMap.fml) ?? []),
      creates: t.creates ?? [],
    })),
    grammar: { commit: manifest.verification?.grammar?.commit ?? "", result: "passed" },
    results: built.result.warnings,
  };
}

/** The FML package (G7): a zip, or why it is blocked. */
export function fmlPackage(
  project: ProjectFile,
  defs: FhirDefinitions,
  request: PackageRequest,
):
  | {
      readonly ok: true;
      readonly download: Download;
      /** The files inside the zip, by path. */
      readonly files: ReadonlyMap<string, Uint8Array>;
    }
  | { readonly ok: false; readonly results: ValidationResult[] } {
  const built = build(project, defs, request);
  if (!built.ok) return built;
  const { name, version } = built.result.manifest.package;
  return {
    ok: true,
    download: {
      fileName: `${name}-${version}.zip`,
      mediaType: "application/zip",
      bytes: built.result.zip,
    },
    files: built.result.files,
  };
}

/** The file of each mapping table sheet in the CSV download, as `cindermed mapping-table` writes them. */
export const CSV_FILES: Readonly<Record<string, string>> = {
  Mapping: "mapping.csv",
  "Value maps": "value-maps.csv",
  Roles: "roles.csv",
  Columns: "columns.csv",
};

/** The delimiters the CSV download takes: comma, and semicolon or tab for Excel in other locales. */
export const CSV_DELIMITERS = [",", ";", "\t"] as const;
export type CsvDelimiter = (typeof CSV_DELIMITERS)[number];

/**
 * The mapping table (H1), written although the project has findings: their codes are in the
 * Issues column. CSV is one zip with a file per sheet; XLSX one workbook.
 */
export function mappingTable(
  project: ProjectFile,
  results: readonly ValidationResult[],
  format: "csv" | "xlsx",
  options: { readonly createdAt: string; readonly delimiter?: CsvDelimiter },
): Download {
  const sheets = mappingTables(project, results);
  const base = `${project.project.name.toLowerCase()}-mapping-table`;
  if (format === "xlsx")
    return {
      fileName: `${base}.xlsx`,
      mediaType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      bytes: toXlsx(sheets, { createdAt: options.createdAt }),
    };
  const encoder = new TextEncoder();
  const files = new Map(
    sheets.map((sheet) => [
      CSV_FILES[sheet.name] ?? `${sheet.name}.csv`,
      encoder.encode(
        toCsv(sheet, options.delimiter === undefined ? {} : { delimiter: options.delimiter }),
      ),
    ]),
  );
  return {
    fileName: `${base}.zip`,
    mediaType: "application/zip",
    bytes: deterministicZip(files, options.createdAt),
  };
}
