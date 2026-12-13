/**
 * BioPortal and FHIR terminology server adapters (E2, N9). The API builds one service from its
 * environment; API keys and passwords stay on the server (specification, "Permissions").
 */
import { bioPortal } from "./bioportal.js";
import { fhirServer } from "./fhir-server.js";
import type { Fetch } from "./http.js";
import { type TerminologyService, terminologyService } from "./service.js";
import type { TerminologyProvider } from "./types.js";

export const packageName = "@cindermed/terminology";

export { BIOPORTAL_URL, bioPortal } from "./bioportal.js";
export { DAY, TtlCache } from "./cache.js";
export { LOINC_FHIR_URL, fhirServer } from "./fhir-server.js";
export type { Fetch } from "./http.js";
export {
  type LookupAnswer,
  type SearchAnswer,
  SystemNotServed,
  type TerminologyService,
  terminologyService,
} from "./service.js";
export {
  LOINC,
  type LookupResult,
  type TermCoding,
  type TerminologyProvider,
  TerminologyUnavailable,
} from "./types.js";

export interface TerminologyConfig {
  /** BIOPORTAL_API_KEY: BioPortal search and lookup. */
  readonly bioportalApiKey?: string;
  /** LOINC_USERNAME and LOINC_PASSWORD: the official LOINC FHIR server. */
  readonly loinc?: { readonly username: string; readonly password: string; readonly url?: string };
  readonly fetch?: Fetch;
  readonly timeout?: number;
}

/**
 * The service of the configured providers: BioPortal first for search, the LOINC server first
 * for lookup, each falling back to the other. Undefined when none is configured: search is off.
 */
export function terminologyFromConfig(config: TerminologyConfig): TerminologyService | undefined {
  const common = {
    ...(config.fetch === undefined ? {} : { fetch: config.fetch }),
    ...(config.timeout === undefined ? {} : { timeout: config.timeout }),
  };
  const bioportal: TerminologyProvider | undefined =
    config.bioportalApiKey === undefined
      ? undefined
      : bioPortal({ apiKey: config.bioportalApiKey, ...common });
  const loinc: TerminologyProvider | undefined =
    config.loinc === undefined
      ? undefined
      : fhirServer({
          username: config.loinc.username,
          password: config.loinc.password,
          ...(config.loinc.url === undefined ? {} : { url: config.loinc.url }),
          ...common,
        });
  const present = (list: (TerminologyProvider | undefined)[]) =>
    list.filter((p): p is TerminologyProvider => p !== undefined);
  const search = present([bioportal, loinc]);
  if (search.length === 0) return undefined;
  return terminologyService({ search, lookup: present([loinc, bioportal]) });
}
