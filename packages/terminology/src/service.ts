/**
 * The terminology service (E2, N9): one interface over the configured providers. Search tries
 * BioPortal first and lookup the FHIR server first; each falls back to the other when the first
 * cannot answer (unreachable, too slow, refused). A provider that answers decides: "not found"
 * from a working server does not ask the next one. Answers are cached for 24 hours.
 */
import { TtlCache } from "./cache.js";
import {
  type LookupResult,
  type TermCoding,
  type TerminologyProvider,
  TerminologyUnavailable,
} from "./types.js";

export interface SearchAnswer {
  readonly results: readonly TermCoding[];
  readonly provider: TerminologyProvider["id"];
}

export type LookupAnswer = LookupResult & { readonly provider: TerminologyProvider["id"] };

export interface TerminologyService {
  /** The systems some provider can search and look up. */
  readonly systems: readonly string[];
  search(text: string, system: string, limit: number): Promise<SearchAnswer>;
  lookup(system: string, code: string): Promise<LookupAnswer>;
}

export interface ServiceOptions {
  /** Providers in the order search tries them. */
  readonly search: readonly TerminologyProvider[];
  /** Providers in the order lookup tries them. */
  readonly lookup: readonly TerminologyProvider[];
  readonly cache?: {
    readonly ttl?: number;
    readonly maxEntries?: number;
    readonly now?: () => number;
  };
}

/** Thrown for a system no provider serves: a caller's mistake, not an outage. */
export class SystemNotServed extends Error {
  constructor(system: string) {
    super(`no terminology provider serves ${system}`);
    this.name = "SystemNotServed";
  }
}

async function firstAnswer<T>(
  providers: readonly TerminologyProvider[],
  system: string,
  ask: (provider: TerminologyProvider) => Promise<T>,
): Promise<{ answer: T; provider: TerminologyProvider["id"] }> {
  const serving = providers.filter((p) => p.systems.includes(system));
  if (serving.length === 0) throw new SystemNotServed(system);
  const reasons: string[] = [];
  for (const provider of serving) {
    try {
      return { answer: await ask(provider), provider: provider.id };
    } catch (error) {
      if (!(error instanceof TerminologyUnavailable)) throw error;
      reasons.push(error.message);
    }
  }
  throw new TerminologyUnavailable(reasons.join("; "));
}

export function terminologyService(options: ServiceOptions): TerminologyService {
  const cache = new TtlCache<SearchAnswer | LookupAnswer>(
    options.cache?.ttl,
    options.cache?.maxEntries,
    options.cache?.now,
  );
  const systems = [...new Set([...options.search, ...options.lookup].flatMap((p) => p.systems))];

  return {
    systems,
    async search(text, system, limit) {
      const key = JSON.stringify(["search", system, limit, text.trim().toLowerCase()]);
      const cached = cache.get(key);
      if (cached !== undefined && "results" in cached) return cached;
      const { answer, provider } = await firstAnswer(options.search, system, (p) =>
        p.search(text.trim(), system, limit),
      );
      const result: SearchAnswer = { results: answer, provider };
      cache.set(key, result);
      return result;
    },
    async lookup(system, code) {
      const key = JSON.stringify(["lookup", system, code.trim()]);
      const cached = cache.get(key);
      if (cached !== undefined && "found" in cached) return cached;
      const { answer, provider } = await firstAnswer(options.lookup, system, (p) =>
        p.lookup(system, code.trim()),
      );
      const result: LookupAnswer = { ...answer, provider };
      cache.set(key, result);
      return result;
    },
  };
}
