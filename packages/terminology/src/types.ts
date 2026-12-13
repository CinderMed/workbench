/** A code found on a terminology server: canonical system, code, display and version. */
export interface TermCoding {
  readonly system: string;
  readonly code: string;
  readonly display?: string;
  readonly version?: string;
}

/** What a lookup found: the code with its display and version, or that the system has no such code. */
export type LookupResult =
  { readonly found: true; readonly coding: TermCoding } | { readonly found: false };

/** One source of codes: BioPortal or a FHIR terminology server. */
export interface TerminologyProvider {
  readonly id: "bioportal" | "fhirServer";
  /** The canonical systems it searches and looks up (for now only `http://loinc.org`). */
  readonly systems: readonly string[];
  /** Codes whose display or code matches the text, at most `limit`. */
  search(text: string, system: string, limit: number): Promise<TermCoding[]>;
  lookup(system: string, code: string): Promise<LookupResult>;
}

/**
 * The server could not answer: unreachable, too slow, refused the credentials or answered with an
 * error. The message names the provider and the status, never the text searched.
 */
export class TerminologyUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TerminologyUnavailable";
  }
}

export const LOINC = "http://loinc.org";
