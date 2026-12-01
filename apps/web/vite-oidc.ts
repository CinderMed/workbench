/**
 * The sign-in address of the development server, as Docker Compose gives it to the web image:
 * `VITE_OIDC_AUTHORITY` when set, else the `OIDC_ISSUER` of the repository's `.env` (the one the
 * API checks tokens against, e.g. Keycloak moved to port 8091), else the app's default.
 */
export function devOidcAuthority(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const own = env["VITE_OIDC_AUTHORITY"];
  if (own !== undefined && own !== "") return undefined; // Vite passes it on by itself.
  const issuer = env["OIDC_ISSUER"];
  return issuer === undefined || issuer === "" ? undefined : issuer;
}
