/**
 * Terminology routes (E2, N9): code search and lookup for signed-in users, through the providers
 * the server is configured with (BioPortal, the LOINC FHIR server). Keys stay on the server; the
 * browser sees codes only. The searched text goes to the provider (N1 allows text searches) but
 * never to the logs.
 *
 * - `GET /api/terminology`: whether search is on, and the systems it serves.
 * - `GET /api/terminology/search?q=…&system=…&limit=…`: codes matching a text or a code.
 * - `GET /api/terminology/lookup?system=…&code=…`: whether the code exists, with its display.
 */
import {
  SystemNotServed,
  type TerminologyService,
  TerminologyUnavailable,
} from "@cindermed/terminology";
import type { FastifyInstance } from "fastify";
import { ProblemError } from "../problem.js";

/** The most codes one search returns. */
export const MAX_RESULTS = 50;

const off = () =>
  new ProblemError({
    code: "terminology-off",
    status: 503,
    title: "Code search is off",
    detail:
      "The server has no terminology provider: set BIOPORTAL_API_KEY or LOINC_USERNAME and LOINC_PASSWORD.",
  });

/** The service's failures as problems: an outage is 503, a system it does not serve 400. */
function problemOf(error: unknown): unknown {
  if (error instanceof TerminologyUnavailable)
    return new ProblemError({
      code: "terminology-unavailable",
      status: 503,
      title: "The terminology server cannot answer",
      detail: error.message,
    });
  if (error instanceof SystemNotServed)
    return new ProblemError({
      code: "system-not-served",
      status: 400,
      title: "The system cannot be searched",
      detail: error.message,
    });
  return error;
}

const coding = {
  type: "object",
  required: ["system", "code"],
  properties: {
    system: { type: "string" },
    code: { type: "string" },
    display: { type: "string" },
    version: { type: "string" },
  },
} as const;

export function terminologyRoutes(app: FastifyInstance, service: TerminologyService | undefined) {
  app.get(
    "/api/terminology",
    {
      schema: {
        response: {
          200: {
            type: "object",
            required: ["search", "systems"],
            properties: {
              search: { type: "boolean" },
              systems: { type: "array", items: { type: "string" } },
            },
          },
        },
      },
    },
    () => ({ search: service !== undefined, systems: service?.systems ?? [] }),
  );

  app.get<{ Querystring: { q: string; system: string; limit?: string } }>(
    "/api/terminology/search",
    {
      schema: {
        querystring: {
          type: "object",
          required: ["q", "system"],
          additionalProperties: false,
          properties: {
            q: { type: "string", minLength: 2, maxLength: 200, pattern: "\\S" },
            system: { type: "string", minLength: 1, maxLength: 500 },
            // Query strings are text, and the API never coerces types: digits, checked below.
            limit: { type: "string", pattern: "^[1-9][0-9]{0,2}$" },
          },
        },
        response: {
          200: {
            type: "object",
            required: ["results", "provider"],
            properties: {
              results: { type: "array", items: coding },
              provider: { type: "string" },
            },
          },
        },
      },
    },
    async (request) => {
      if (service === undefined) throw off();
      const { q, system, limit } = request.query;
      const count = limit === undefined ? 20 : Number(limit);
      if (count > MAX_RESULTS)
        throw new ProblemError({
          code: "bad-request",
          status: 400,
          title: "The request is not valid",
          detail: `limit must be at most ${String(MAX_RESULTS)}`,
        });
      try {
        return await service.search(q, system, count);
      } catch (error) {
        throw problemOf(error);
      }
    },
  );

  app.get<{ Querystring: { system: string; code: string } }>(
    "/api/terminology/lookup",
    {
      schema: {
        querystring: {
          type: "object",
          required: ["system", "code"],
          additionalProperties: false,
          properties: {
            system: { type: "string", minLength: 1, maxLength: 500 },
            code: { type: "string", minLength: 1, maxLength: 200, pattern: "\\S" },
          },
        },
        response: {
          200: {
            type: "object",
            required: ["found", "provider"],
            properties: { found: { type: "boolean" }, coding, provider: { type: "string" } },
          },
        },
      },
    },
    async (request) => {
      if (service === undefined) throw off();
      try {
        return await service.lookup(request.query.system, request.query.code);
      } catch (error) {
        throw problemOf(error);
      }
    },
  );
}
