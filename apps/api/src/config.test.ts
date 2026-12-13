import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readServerConfig } from "./config.js";

describe("readServerConfig", () => {
  it("defaults to 0.0.0.0:3000", () => {
    expect(readServerConfig({})).toEqual({
      host: "0.0.0.0",
      port: 3000,
      fhir: { dataDir: join(homedir(), ".fhir"), offline: false },
    });
  });

  it("reads HOST and PORT", () => {
    expect(readServerConfig({ HOST: "127.0.0.1", PORT: "8000" })).toMatchObject({
      host: "127.0.0.1",
      port: 8000,
    });
  });

  it("reads where the FHIR packages and indexes live, the registry and offline mode (ADR-0030)", () => {
    expect(
      readServerConfig({
        FHIR_DATA_DIR: "/app/.fhir",
        FHIR_PACKAGE_REGISTRY: "https://registry.example.org",
        FHIR_OFFLINE: "true",
      }).fhir,
    ).toEqual({ dataDir: "/app/.fhir", registry: "https://registry.example.org", offline: true });
    expect(readServerConfig({ FHIR_OFFLINE: "false", FHIR_PACKAGE_REGISTRY: "" }).fhir).toEqual({
      dataDir: join(homedir(), ".fhir"),
      offline: false,
    });
    expect(() => readServerConfig({ FHIR_OFFLINE: "yes" })).toThrow(
      'FHIR_OFFLINE must be true or false, got "yes"',
    );
  });

  it("reads DATABASE_URL when set", () => {
    expect(readServerConfig({ DATABASE_URL: "postgres://x@db/y" }).databaseUrl).toBe(
      "postgres://x@db/y",
    );
    expect(readServerConfig({ DATABASE_URL: "" })).not.toHaveProperty("databaseUrl");
  });

  it("reads the sign-in settings, with the certificate endpoint and client defaulted (#19)", () => {
    expect(readServerConfig({ OIDC_ISSUER: "http://kc:8081/realms/r/" }).oidc).toEqual({
      issuer: "http://kc:8081/realms/r",
      clientId: "cindermed-web",
      jwksUrl: "http://kc:8081/realms/r/protocol/openid-connect/certs",
    });
    expect(
      readServerConfig({
        OIDC_ISSUER: "http://localhost:8081/realms/cindermed",
        OIDC_CLIENT_ID: "web",
        OIDC_JWKS_URL: "http://keycloak:8080/realms/cindermed/protocol/openid-connect/certs",
      }).oidc,
    ).toMatchObject({
      clientId: "web",
      jwksUrl: expect.stringContaining("keycloak:8080") as unknown,
    });
    expect(readServerConfig({ OIDC_ISSUER: "" })).not.toHaveProperty("oidc");
  });

  it("reads the trusted proxies as addresses, ranges or names", () => {
    expect(readServerConfig({ TRUST_PROXY: "uniquelocal" }).trustProxy).toEqual(["uniquelocal"]);
    expect(readServerConfig({ TRUST_PROXY: "10.0.0.0/8, 127.0.0.1" }).trustProxy).toEqual([
      "10.0.0.0/8",
      "127.0.0.1",
    ]);
    expect(readServerConfig({})).not.toHaveProperty("trustProxy");
  });

  it("reads the terminology providers, keys only from the environment (E2)", () => {
    expect(readServerConfig({})).not.toHaveProperty("terminology");
    expect(readServerConfig({ BIOPORTAL_API_KEY: "", LOINC_USERNAME: "" })).not.toHaveProperty(
      "terminology",
    );
    expect(readServerConfig({ BIOPORTAL_API_KEY: "k" }).terminology).toEqual({
      bioportalApiKey: "k",
    });
    expect(
      readServerConfig({
        LOINC_USERNAME: "u",
        LOINC_PASSWORD: "p",
        LOINC_FHIR_URL: "https://tx.example",
      }).terminology,
    ).toEqual({ loinc: { username: "u", password: "p", url: "https://tx.example" } });
    expect(() => readServerConfig({ LOINC_USERNAME: "u" })).toThrow(
      "LOINC_USERNAME and LOINC_PASSWORD go together",
    );
  });

  it.each(["0", "70000", "abc", "3.5"])("rejects PORT=%s", (port) => {
    expect(() => readServerConfig({ PORT: port })).toThrow("PORT must be an integer");
  });
});
