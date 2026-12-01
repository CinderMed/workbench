import { describe, expect, it } from "vitest";
import { devOidcAuthority } from "../vite-oidc";

describe("the development server's sign-in address", () => {
  it("takes OIDC_ISSUER from the repository's .env, as Docker Compose does", () => {
    expect(devOidcAuthority({ OIDC_ISSUER: "http://localhost:8091/realms/cindermed" })).toBe(
      "http://localhost:8091/realms/cindermed",
    );
  });

  it("leaves VITE_OIDC_AUTHORITY, when set, to Vite", () => {
    expect(
      devOidcAuthority({
        VITE_OIDC_AUTHORITY: "http://localhost:9000/realms/x",
        OIDC_ISSUER: "http://localhost:8091/realms/cindermed",
      }),
    ).toBeUndefined();
  });

  it("keeps the app's default without either", () => {
    expect(devOidcAuthority({})).toBeUndefined();
    expect(devOidcAuthority({ OIDC_ISSUER: "" })).toBeUndefined();
  });
});
