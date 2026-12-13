import { homedir } from "node:os";
import { join } from "node:path";

export interface ServerConfig {
  host: string;
  port: number;
  /** PostgreSQL connection string; without it the API serves only health and docs. */
  databaseUrl?: string;
  /** Sign-in (#19): without it every caller is refused. */
  oidc?: OidcConfig;
  /**
   * Proxies in front of the API whose `X-Forwarded-For` is trusted (TRUST_PROXY): addresses,
   * ranges or names such as `uniquelocal` (comma-separated). Behind the web proxy every request
   * comes from it, so without this the per-address rate limit would be one limit for everyone.
   * Absent: the TCP peer is the client.
   */
  trustProxy?: string[];
  /** The projects' FHIR definitions (ADR-0030). */
  fhir: FhirConfig;
  /** Code search and lookup (E2): absent when no provider is configured, so search is off. */
  terminology?: TerminologySettings;
}

/**
 * The terminology providers (E2, N9). The key and the password live only in the server's
 * environment: never in the database, the UI or an export.
 */
export interface TerminologySettings {
  /** BIOPORTAL_API_KEY. */
  readonly bioportalApiKey?: string;
  /** LOINC_USERNAME and LOINC_PASSWORD (a free LOINC account), LOINC_FHIR_URL (default fhir.loinc.org). */
  readonly loinc?: { readonly username: string; readonly password: string; readonly url?: string };
}

export interface FhirConfig {
  /**
   * The data folder (FHIR_DATA_DIR): the FHIR package cache, uploaded packages and built
   * indexes. Docker Compose mounts the `fhir-packages` volume there. Default: `~/.fhir`.
   */
  readonly dataDir: string;
  /** The package registry (FHIR_PACKAGE_REGISTRY). Default: packages.fhir.org. */
  readonly registry?: string;
  /** Never download packages (FHIR_OFFLINE=true): they must be in the cache or uploaded. */
  readonly offline: boolean;
}

export interface OidcConfig {
  /** The realm's issuer, as tokens name it (OIDC_ISSUER). */
  readonly issuer: string;
  /** The web client tokens are issued to (OIDC_CLIENT_ID). */
  readonly clientId: string;
  /**
   * Where the API fetches the realm's public keys (OIDC_JWKS_URL). Default: the issuer's
   * certificate endpoint. In Docker Compose the issuer is the browser's address
   * (localhost:8081) and the API reaches Keycloak at keycloak:8080, so it is set apart.
   */
  readonly jwksUrl: string;
}

/** Reads the listening address from the environment (defaults suit Docker Compose). */
export function readServerConfig(env: Readonly<Record<string, string | undefined>>): ServerConfig {
  const port = Number(env["PORT"] ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be an integer between 1 and 65535, got "${env["PORT"] ?? ""}"`);
  }
  const set = (name: string) => {
    const value = env[name];
    return value === undefined || value === "" ? undefined : value;
  };
  const databaseUrl = set("DATABASE_URL");
  const issuer = set("OIDC_ISSUER")?.replace(/\/+$/, "");
  const oidc =
    issuer === undefined
      ? undefined
      : {
          issuer,
          clientId: set("OIDC_CLIENT_ID") ?? "cindermed-web",
          jwksUrl: set("OIDC_JWKS_URL") ?? `${issuer}/protocol/openid-connect/certs`,
        };
  const proxy = set("TRUST_PROXY");
  const trustProxy = proxy
    ?.split(",")
    .map((p) => p.trim())
    .filter((p) => p !== "");
  const offline = set("FHIR_OFFLINE");
  if (offline !== undefined && offline !== "true" && offline !== "false")
    throw new Error(`FHIR_OFFLINE must be true or false, got "${offline}"`);
  const registry = set("FHIR_PACKAGE_REGISTRY");
  const fhir: FhirConfig = {
    dataDir: set("FHIR_DATA_DIR") ?? join(homedir(), ".fhir"),
    ...(registry === undefined ? {} : { registry }),
    offline: offline === "true",
  };
  const bioportalApiKey = set("BIOPORTAL_API_KEY");
  const loincUser = set("LOINC_USERNAME");
  const loincPassword = set("LOINC_PASSWORD");
  if ((loincUser === undefined) !== (loincPassword === undefined))
    throw new Error("LOINC_USERNAME and LOINC_PASSWORD go together: set both or neither");
  const loincUrl = set("LOINC_FHIR_URL");
  const terminology: TerminologySettings = {
    ...(bioportalApiKey === undefined ? {} : { bioportalApiKey }),
    ...(loincUser === undefined || loincPassword === undefined
      ? {}
      : {
          loinc: {
            username: loincUser,
            password: loincPassword,
            ...(loincUrl === undefined ? {} : { url: loincUrl }),
          },
        }),
  };
  return {
    host: env["HOST"] ?? "0.0.0.0",
    port,
    fhir,
    ...(databaseUrl === undefined ? {} : { databaseUrl }),
    ...(oidc === undefined ? {} : { oidc }),
    ...(trustProxy === undefined ? {} : { trustProxy }),
    ...(Object.keys(terminology).length === 0 ? {} : { terminology }),
  };
}
