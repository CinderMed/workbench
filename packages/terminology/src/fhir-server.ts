/**
 * A FHIR terminology server (E2), preconfigured for the official LOINC server `fhir.loinc.org`
 * (FHIR R4, Basic authentication with a free LOINC account): search with `ValueSet/$expand` and a
 * text filter on the system's implicit ValueSet, lookup with `CodeSystem/$lookup`. Answer codes
 * (`LA…`) are codes of `http://loinc.org` too.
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

export const LOINC_FHIR_URL = "https://fhir.loinc.org";
/** The implicit ValueSet of all the codes of each system. */
const ALL_CODES: Readonly<Record<string, string>> = { [LOINC]: "http://loinc.org/vs" };

export interface FhirServerOptions {
  readonly url?: string;
  readonly username?: string;
  readonly password?: string;
  readonly fetch?: Fetch;
  readonly timeout?: number;
}

/** Whether an OperationOutcome says the code is unknown. */
function saysNotFound(body: unknown): boolean {
  const issues = field(body, "issue");
  return (
    Array.isArray(issues) &&
    issues.some((issue) => {
      const code = field(issue, "code");
      return code === "not-found" || code === "code-invalid";
    })
  );
}

export function fhirServer(options: FhirServerOptions = {}): TerminologyProvider {
  const base = withoutTrailingSlashes(options.url ?? LOINC_FHIR_URL);
  const fetch = options.fetch ?? globalThis.fetch;
  const timeout = options.timeout ?? DEFAULT_TIMEOUT;
  const headers: Record<string, string> =
    options.username === undefined
      ? {}
      : {
          authorization: `Basic ${Buffer.from(`${options.username}:${options.password ?? ""}`).toString("base64")}`,
        };
  const valueSetOf = (system: string) => {
    const valueSet = ALL_CODES[system];
    if (valueSet === undefined) throw new Error(`the terminology server does not serve ${system}`);
    return valueSet;
  };

  return {
    id: "fhirServer",
    systems: Object.keys(ALL_CODES),
    async search(query, system, limit) {
      const params = new URLSearchParams({
        url: valueSetOf(system),
        filter: query,
        count: String(limit),
      });
      const { status, body } = await getJson(
        fetch,
        "FHIR terminology server",
        `${base}/ValueSet/$expand?${params.toString()}`,
        headers,
        timeout,
      );
      if (status !== 200)
        throw new TerminologyUnavailable(
          `FHIR terminology server: $expand answered ${String(status)}`,
        );
      const contains = field(field(body, "expansion"), "contains");
      if (contains === undefined) return [];
      if (!Array.isArray(contains))
        throw new TerminologyUnavailable("FHIR terminology server: the expansion is not a list");
      return contains
        .flatMap((item): TermCoding[] => {
          const code = text(field(item, "code"));
          if (code === undefined) return [];
          const display = text(field(item, "display"));
          const version = text(field(item, "version"));
          return [
            {
              system: text(field(item, "system")) ?? system,
              code,
              ...(display === undefined ? {} : { display }),
              ...(version === undefined ? {} : { version }),
            },
          ];
        })
        .filter((c) => c.system === system)
        .slice(0, limit);
    },
    async lookup(system, code): Promise<LookupResult> {
      valueSetOf(system);
      const params = new URLSearchParams({ system, code });
      const { status, body } = await getJson(
        fetch,
        "FHIR terminology server",
        `${base}/CodeSystem/$lookup?${params.toString()}`,
        headers,
        timeout,
      );
      if (status === 404 || ((status === 400 || status === 422) && saysNotFound(body)))
        return { found: false };
      if (status !== 200)
        throw new TerminologyUnavailable(
          `FHIR terminology server: $lookup answered ${String(status)}`,
        );
      const parameters = field(body, "parameter");
      if (!Array.isArray(parameters))
        throw new TerminologyUnavailable(
          "FHIR terminology server: the lookup answer has no parameters",
        );
      const value = (name: string) =>
        text(
          field(
            parameters.find((p) => field(p, "name") === name),
            "valueString",
          ),
        );
      const display = value("display");
      const version = value("version");
      return {
        found: true,
        coding: {
          system,
          code,
          ...(display === undefined ? {} : { display }),
          ...(version === undefined ? {} : { version }),
        },
      };
    },
  };
}
