/**
 * BioPortal (`data.bioontology.org`), ontology `LOINC` (E2): text search and lookup of a class by
 * its code. BioPortal's LOINC is derived from UMLS; its classes are
 * `http://purl.bioontology.org/ontology/LNC/<code>` with the code as `notation`. The API key goes
 * in the `Authorization` header (`apikey token=…`), never in the URL, so it stays out of logs.
 */
import {
  DEFAULT_TIMEOUT,
  type Fetch,
  field,
  getJson,
  text,
  withoutTrailingSlashes,
} from "./http.js";
import {
  LOINC,
  type LookupResult,
  type TermCoding,
  type TerminologyProvider,
  TerminologyUnavailable,
} from "./types.js";

export const BIOPORTAL_URL = "https://data.bioontology.org";
const CLASS_BASE = "http://purl.bioontology.org/ontology/LNC/";
/** The canonical systems and their BioPortal ontology. */
const ONTOLOGIES: Readonly<Record<string, string>> = { [LOINC]: "LOINC" };

export interface BioPortalOptions {
  readonly apiKey: string;
  readonly url?: string;
  readonly fetch?: Fetch;
  readonly timeout?: number;
}

/** The coding of a BioPortal class, or undefined when it has no code. */
function codingOf(system: string, item: unknown): TermCoding | undefined {
  const id = text(field(item, "@id"));
  const code =
    text(field(item, "notation")) ??
    (id?.startsWith(CLASS_BASE) === true ? id.slice(CLASS_BASE.length) : undefined);
  if (code === undefined) return undefined;
  const display = text(field(item, "prefLabel"));
  return { system, code, ...(display === undefined ? {} : { display }) };
}

export function bioPortal(options: BioPortalOptions): TerminologyProvider {
  const base = withoutTrailingSlashes(options.url ?? BIOPORTAL_URL);
  const fetch = options.fetch ?? globalThis.fetch;
  const timeout = options.timeout ?? DEFAULT_TIMEOUT;
  const headers = { authorization: `apikey token=${options.apiKey}` };
  const ontologyOf = (system: string) => {
    const ontology = ONTOLOGIES[system];
    if (ontology === undefined) throw new Error(`BioPortal does not serve ${system}`);
    return ontology;
  };

  return {
    id: "bioportal",
    systems: Object.keys(ONTOLOGIES),
    async search(query, system, limit) {
      const params = new URLSearchParams({
        q: query,
        ontologies: ontologyOf(system),
        pagesize: String(limit),
        include: "prefLabel,notation",
        display_links: "false",
        display_context: "false",
      });
      const { status, body } = await getJson(
        fetch,
        "BioPortal",
        `${base}/search?${params.toString()}`,
        headers,
        timeout,
      );
      if (status !== 200)
        throw new TerminologyUnavailable(`BioPortal: search answered ${String(status)}`);
      const collection = field(body, "collection");
      if (!Array.isArray(collection))
        throw new TerminologyUnavailable("BioPortal: the search answer has no collection");
      return collection
        .map((item) => codingOf(system, item))
        .filter((c): c is TermCoding => c !== undefined)
        .slice(0, limit);
    },
    async lookup(system, code): Promise<LookupResult> {
      const ontology = ontologyOf(system);
      const id = encodeURIComponent(`${CLASS_BASE}${code}`);
      const { status, body } = await getJson(
        fetch,
        "BioPortal",
        `${base}/ontologies/${ontology}/classes/${id}?include=prefLabel,notation&display_links=false&display_context=false`,
        headers,
        timeout,
      );
      if (status === 404) return { found: false };
      if (status !== 200)
        throw new TerminologyUnavailable(`BioPortal: lookup answered ${String(status)}`);
      const coding = codingOf(system, body);
      return coding === undefined ? { found: false } : { found: true, coding };
    },
  };
}
