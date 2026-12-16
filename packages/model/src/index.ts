/** Project JSON Schemas, generated types and integrity rules */
export const packageName = "@cindermed/model";

export {
  MANIFEST_FORMAT_VERSION,
  NORMALIZATION_FORMAT_VERSION,
  PROJECT_FORMAT_VERSION,
  manifestSchema,
  normalizationSchema,
  projectSchema,
} from "./schemas.js";
export {
  SCHEMA_VIOLATION,
  isExportManifest,
  isNormalizationSpec,
  isProjectFile,
  validateManifestSchema,
  validateNormalizationSchema,
  validateProjectSchema,
} from "./schema-validation.js";
export {
  isValid,
  type ObjectKind,
  type ResultFix,
  type Severity,
  type ValidationResult,
} from "./validation-result.js";

// Types generated from the JSON Schemas (ADR-0004). The project types are the main vocabulary
// and are exported by name; normalization and manifest share some names (e.g. Column), so their
// definitions are grouped under a namespace and only the root types are exported by name.
export type * from "./generated/project.js";
export type { NormalizationSpec } from "./generated/normalization.js";
export type * as Normalization from "./generated/normalization.js";
export type { ExportManifest } from "./generated/manifest.js";
export type * as Manifest from "./generated/manifest.js";

export { IntegrityCode, MAX_ID_LENGTH, checkIntegrity, idLength } from "./integrity/index.js";
export { rowValueMaps } from "./integrity/project-index.js";
export { type FoundCoding, codingKey, codingsIn, isCoding } from "./terminology/codings.js";
export { QualityCode, checkQuality } from "./quality/index.js";
export {
  FALSE_VALUES,
  TRUE_VALUES,
  canonicalText,
  parseBoolean,
  parseDate,
  parseDateTime,
  parseDecimal,
  parseInteger,
  withTimeZone,
  type DecimalSeparator,
  type ZoneRules,
} from "./values/index.js";
export {
  TZDATA_VERSION,
  columnTimeZone,
  formatHasTime,
  isFixedOffset,
  isKnownTimeZone,
  takesTimeZone,
} from "./values/time-zones.js";

export {
  type Migration,
  type MigrationOutcome,
  PROJECT_MIGRATIONS,
  type ParsedProject,
  ProjectFileCode,
  migrateProject,
  parseProject,
  serializeProject,
  validateProject,
} from "./project-file/index.js";
export {
  FHIR_VERSIONS,
  type FhirVersion,
  type HeaderError,
  type NewProjectSettings,
  checkHeader,
  columnIds,
  idFrom,
  newProject,
} from "./project-file/new-project.js";
export {
  type ApplyResult,
  type Change,
  type ObjectValues,
  type StoredKind,
  type Touched,
  applyChanges,
  nextRowCode,
  objectKey,
} from "./changes/index.js";
