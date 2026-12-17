/**
 * The API client of the signed-in app (module 4): every call carries the access token, and an
 * RFC 9457 problem becomes an `ApiError` with its code, so screens can say what went wrong. The
 * API is on the same origin (`/api`, the web proxy in Docker Compose and Vite's in development).
 */
import type { ProjectFile, ValidationResult } from "@cindermed/model";

export interface Problem {
  readonly code: string;
  readonly status: number;
  readonly title: string;
  readonly detail?: string;
  readonly results?: readonly ValidationResult[];
  /** A 409 `conflict`: the objects that changed since they were read (ADR-0028). */
  readonly conflicts?: readonly {
    readonly kind: string;
    readonly id: string;
    readonly version: string | null;
    readonly value: unknown;
  }[];
}

export class ApiError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.detail ?? problem.title);
  }
  get status(): number {
    return this.problem.status;
  }
}

export type Role = "owner" | "mapper" | "reviewer" | "engineer" | "viewer";

export interface ProjectSummary {
  readonly id: string;
  readonly name: string;
  readonly fhirVersion: string;
  readonly role: Role;
}

export interface Me {
  readonly user: { readonly id: string; readonly name: string; readonly email: string };
  readonly projects: readonly { readonly id: string; readonly name: string; readonly role: Role }[];
}

export interface Member {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role: Role;
}

export interface Members {
  readonly members: readonly Member[];
  readonly invitations: readonly { readonly email: string; readonly role: Role }[];
}

/** One change of a batch, as the API takes it (`POST /projects/{p}/entities:batch`). */
export type BatchChange =
  | { op: "create"; kind: string; value: unknown; parentId?: string }
  | { op: "update"; kind: string; id: string; value: unknown; readVersion: string }
  | { op: "delete"; kind: string; id: string; readVersion: string };

/** A comment as the API returns it (A6, ADR-0029). */
export interface ApiComment {
  readonly id: string;
  readonly target: { readonly kind: CommentKind; readonly id: string };
  readonly version: string;
  readonly author: string;
  readonly createdAt: string;
  readonly text: string;
  readonly replyTo?: string;
  readonly resolved?: boolean;
  readonly on?: { readonly field: string } | { readonly entry: string };
}

/** The objects that take comments: they have a review. */
export type CommentKind = "column" | "instance" | "mapping" | "valueMap";

export interface NewComment {
  readonly target: { readonly kind: CommentKind; readonly id: string };
  readonly text: string;
  readonly replyTo?: string;
  readonly on?: { readonly field: string } | { readonly entry: string };
}

/** The settings of a project (`GET /projects/{p}`), at their version. */
export interface ProjectSettings {
  readonly version: string;
  readonly settings: {
    readonly fhirVersion: string;
    readonly packages?: readonly { readonly name: string; readonly version: string }[];
  } & Record<string, unknown>;
}

/** A project's FHIR definition index (ADR-0030): its id, packages and left-out definitions. */
export interface FhirIndexInfo {
  readonly indexId: string;
  readonly fhirVersion: string;
  readonly packages: readonly {
    readonly id: string;
    readonly version: string;
    readonly tarballSha256?: string;
  }[];
  readonly issues: readonly { readonly code: string; readonly message: string }[];
}

/** A FHIR package uploaded to a project as a `.tgz` (A1, ADR-0030). */
export interface UploadedPackage {
  readonly id: string;
  readonly version: string;
  readonly tarballSha256: string;
}

export interface ApiClient {
  readonly me: () => Promise<Me>;
  readonly projects: () => Promise<ProjectSummary[]>;
  /** A new project from a project file (H3, any JSON: the server checks it); it may get another id. */
  readonly importProject: (file: unknown) => Promise<{ id: string }>;
  /** The project file, as text (H3 export). */
  readonly exportProject: (id: string) => Promise<string>;
  /** The members of a project and the invitations waiting (A2). */
  readonly members: (project: string) => Promise<Members>;
  /** Invites by email: `member` when that person already signed in, else `invitation`. */
  readonly invite: (project: string, email: string, role: Role) => Promise<"member" | "invitation">;
  readonly setRole: (project: string, user: string, role: Role) => Promise<void>;
  readonly removeMember: (project: string, user: string) => Promise<void>;
  readonly withdrawInvitation: (project: string, email: string) => Promise<void>;
  /** The project file with every object's version, by `kind/id` (the grid's store). */
  readonly loadProject: (
    project: string,
  ) => Promise<{ project: ProjectFile; versions: Record<string, string> }>;
  /** Several changes in one transaction, all or nothing (A3, D8). */
  readonly batch: (project: string, changes: readonly BatchChange[]) => Promise<void>;
  /** The comments of a project (A6): all, the unresolved ones, or those that mention me. */
  readonly comments: (project: string, filter?: "unresolved" | "mentions") => Promise<ApiComment[]>;
  readonly addComment: (project: string, comment: NewComment) => Promise<ApiComment>;
  /** Resolves or reopens a comment, at the version read. */
  readonly resolveComment: (
    project: string,
    comment: ApiComment,
    resolved: boolean,
  ) => Promise<void>;
  /** Deletes a comment and its replies, at the version read. */
  readonly deleteComment: (project: string, comment: ApiComment) => Promise<void>;
  /** The project settings with their version. */
  readonly settings: (project: string) => Promise<ProjectSettings>;
  /** Changes some settings, at the version read (owners only). */
  readonly updateSettings: (
    project: string,
    change: Record<string, unknown>,
    readVersion: string,
  ) => Promise<void>;
  /** The project's FHIR definition index, built by the API on first use (ADR-0030). */
  readonly fhirIndex: (project: string) => Promise<FhirIndexInfo>;
  /** A file of the project's index (`index.json`, `types/Patient.json`, …). */
  readonly fhirIndexFile: (project: string, indexId: string, file: string) => Promise<string>;
  /** The FHIR packages uploaded to the project. */
  readonly fhirPackages: (project: string) => Promise<UploadedPackage[]>;
  /** Uploads a FHIR package tarball (`.tgz`) for the project (owners only). */
  readonly uploadFhirPackage: (project: string, tarball: Blob) => Promise<UploadedPackage>;
  /** Removes an uploaded FHIR package (owners only). */
  readonly removeFhirPackage: (project: string, id: string, version: string) => Promise<void>;
  /** Whether the server can search codes, and in which systems (E2). */
  readonly terminology: () => Promise<TerminologyStatus>;
  /** Codes whose display or code matches the text (E2), through the server's providers. */
  readonly searchCodes: (text: string, system: string, limit?: number) => Promise<FoundCode[]>;
  /** The server's full validation, FHIR level included. */
  readonly issues: (project: string) => Promise<ServerIssues>;
  /** Generates the FML and checks it against the grammar, without a download (G10). */
  readonly verify: (project: string, packageVersion?: string) => Promise<Verification>;
  /** A download: the FML package, the mapping table or the project file (G7, H1, H3). */
  readonly exportFile: (project: string, request: ExportRequest) => Promise<ExportedFile>;
}

/** The outcome of the FHIR level of the server's validation. */
export type ServerFhirCheck =
  | { readonly kind: "checked"; readonly fhirVersion: string }
  | { readonly kind: "notRun" }
  | { readonly kind: "unavailable"; readonly message: string };

/** The server's full validation of a project (`GET /projects/{p}/issues`). */
export interface ServerIssues {
  readonly results: readonly ValidationResult[];
  readonly fhir: ServerFhirCheck;
  readonly errors: number;
  readonly warnings: number;
}

/** Consecutive lines of a map in one rule (1-based, inclusive), and the mapping row of the rule. */
export interface RuleSpan {
  readonly from: number;
  readonly to: number;
  readonly rule: string;
  readonly mappingId?: string;
}

/** FML generation and grammar check without a download (`POST /projects/{p}/verify`, G10). */
export type Verification =
  | {
      readonly ok: true;
      readonly package: { readonly name: string; readonly version: string };
      readonly grammar: { readonly commit: string; readonly result: "passed" };
      /** One per table; `fml` and `rules` only for the roles of the FML view (G6). */
      readonly tables: readonly {
        readonly source: string;
        readonly creates: readonly string[];
        readonly fml?: string;
        readonly rules?: readonly RuleSpan[];
      }[];
      readonly results: readonly ValidationResult[];
    }
  | { readonly ok: false; readonly results: readonly ValidationResult[] };

/** What to download (`POST /projects/{p}/exports`). */
export type ExportRequest =
  | { readonly format: "fml"; readonly packageVersion?: string }
  | { readonly format: "csv"; readonly delimiter?: "," | ";" | "\t" }
  | { readonly format: "xlsx" }
  | { readonly format: "json" };

/** A downloaded file: its name from the server, and its bytes. */
export interface ExportedFile {
  readonly name: string;
  readonly data: Blob;
}

/** The file name of a `content-disposition: attachment; filename="…"` header. */
export function attachmentName(header: string | null, fallback: string): string {
  const match = header === null ? null : /filename="([^"]*)"/.exec(header);
  return match?.[1] ?? fallback;
}

export interface TerminologyStatus {
  readonly search: boolean;
  readonly systems: readonly string[];
}

/** A code found by a search: canonical system, code, display and version. */
export interface FoundCode {
  readonly system: string;
  readonly code: string;
  readonly display?: string;
  readonly version?: string;
}

/** The access token of the signed-in user, or null to sign in again. */
export type TokenSource = () => Promise<string | null>;

async function problemOf(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as Partial<Problem>;
    if (typeof body.code === "string")
      return new ApiError({
        code: body.code,
        status: response.status,
        title: body.title ?? response.statusText,
        ...(body.detail === undefined ? {} : { detail: body.detail }),
        ...(body.results === undefined ? {} : { results: body.results }),
        ...(body.conflicts === undefined ? {} : { conflicts: body.conflicts }),
      });
  } catch {
    // Not a problem document: described by its status below.
  }
  return new ApiError({ code: "http", status: response.status, title: response.statusText });
}

export interface ApiOptions {
  /** Called when the API says the session is over (401): typically, sign in again. */
  readonly onUnauthenticated?: () => void;
  readonly fetch?: typeof fetch;
}

export function createApiClient(token: TokenSource, options: ApiOptions = {}): ApiClient {
  const fetcher = options.fetch ?? fetch;
  const call = async (
    method: string,
    path: string,
    body?: unknown,
    ifMatch?: string,
  ): Promise<Response> => {
    // A Blob is sent as it is (an uploaded package); anything else as JSON.
    const raw = body instanceof Blob;
    const access = await token();
    if (access === null) {
      options.onUnauthenticated?.();
      throw new ApiError({ code: "unauthenticated", status: 401, title: "Sign in again" });
    }
    const response = await fetcher(`/api${path}`, {
      method,
      headers: {
        authorization: `Bearer ${access}`,
        ...(ifMatch === undefined ? {} : { "if-match": `"${ifMatch}"` }),
        ...(body === undefined
          ? {}
          : { "content-type": raw ? "application/octet-stream" : "application/json" }),
      },
      ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
    });
    if (response.status === 401) options.onUnauthenticated?.();
    if (!response.ok) throw await problemOf(response);
    return response;
  };
  const json = async <T>(method: string, path: string, body?: unknown): Promise<T> =>
    (await call(method, path, body)).json() as Promise<T>;
  return {
    me: () => json<Me>("GET", "/me"),
    projects: () => json<ProjectSummary[]>("GET", "/projects"),
    importProject: (file) => json<{ id: string }>("POST", "/projects:import", file),
    exportProject: async (id) =>
      (
        await call("POST", `/projects/${encodeURIComponent(id)}/exports`, { format: "json" })
      ).text(),
    issues: (p) => json<ServerIssues>("GET", `/projects/${encodeURIComponent(p)}/issues`),
    verify: (p, packageVersion) =>
      json<Verification>(
        "POST",
        `/projects/${encodeURIComponent(p)}/verify`,
        packageVersion === undefined ? {} : { packageVersion },
      ),
    exportFile: async (p, request) => {
      const response = await call("POST", `/projects/${encodeURIComponent(p)}/exports`, request);
      return {
        name: attachmentName(response.headers.get("content-disposition"), `${p}.${request.format}`),
        data: await response.blob(),
      };
    },
    members: (p) => json<Members>("GET", `/projects/${encodeURIComponent(p)}/members`),
    invite: async (p, email, role) => {
      const body = await json<{ member?: unknown; invitation?: unknown }>(
        "POST",
        `/projects/${encodeURIComponent(p)}/invitations`,
        { email, role },
      );
      return body.member === undefined ? "invitation" : "member";
    },
    setRole: async (p, user, role) => {
      await call("PUT", `/projects/${encodeURIComponent(p)}/members/${encodeURIComponent(user)}`, {
        role,
      });
    },
    removeMember: async (p, user) => {
      await call(
        "DELETE",
        `/projects/${encodeURIComponent(p)}/members/${encodeURIComponent(user)}`,
      );
    },
    loadProject: (p) =>
      json<{ project: ProjectFile; versions: Record<string, string> }>(
        "GET",
        `/projects/${encodeURIComponent(p)}/file`,
      ),
    batch: async (p, changes) => {
      await call("POST", `/projects/${encodeURIComponent(p)}/entities:batch`, { changes });
    },
    comments: (p, filter) =>
      json<ApiComment[]>(
        "GET",
        `/projects/${encodeURIComponent(p)}/comments${
          filter === "unresolved" ? "?unresolved=true" : filter === "mentions" ? "?mentions=me" : ""
        }`,
      ),
    addComment: (p, comment) =>
      json<ApiComment>("POST", `/projects/${encodeURIComponent(p)}/comments`, comment),
    resolveComment: async (p, comment, resolved) => {
      await call(
        "PATCH",
        `/projects/${encodeURIComponent(p)}/comments/${encodeURIComponent(comment.id)}`,
        { resolved },
        comment.version,
      );
    },
    deleteComment: async (p, comment) => {
      await call(
        "DELETE",
        `/projects/${encodeURIComponent(p)}/comments/${encodeURIComponent(comment.id)}`,
        undefined,
        comment.version,
      );
    },
    settings: (p) => json<ProjectSettings>("GET", `/projects/${encodeURIComponent(p)}`),
    updateSettings: async (p, change, readVersion) => {
      await call("PATCH", `/projects/${encodeURIComponent(p)}`, change, readVersion);
    },
    fhirIndex: (p) => json<FhirIndexInfo>("GET", `/projects/${encodeURIComponent(p)}/fhir-defs`),
    fhirIndexFile: async (p, indexId, file) =>
      (
        await call(
          "GET",
          `/projects/${encodeURIComponent(p)}/fhir-defs/${encodeURIComponent(indexId)}/${file
            .split("/")
            .map(encodeURIComponent)
            .join("/")}`,
        )
      ).text(),
    fhirPackages: async (p) =>
      (
        await json<{ packages: UploadedPackage[] }>(
          "GET",
          `/projects/${encodeURIComponent(p)}/fhir-packages`,
        )
      ).packages,
    uploadFhirPackage: (p, tarball) =>
      json<UploadedPackage>("POST", `/projects/${encodeURIComponent(p)}/fhir-packages`, tarball),
    removeFhirPackage: async (p, id, version) => {
      await call(
        "DELETE",
        `/projects/${encodeURIComponent(p)}/fhir-packages/${encodeURIComponent(id)}/${encodeURIComponent(version)}`,
      );
    },
    terminology: () => json<TerminologyStatus>("GET", "/terminology"),
    searchCodes: async (text, system, limit) => {
      const query = new URLSearchParams({
        q: text,
        system,
        ...(limit === undefined ? {} : { limit: String(limit) }),
      });
      return (
        await json<{ results: FoundCode[] }>("GET", `/terminology/search?${query.toString()}`)
      ).results;
    },
    withdrawInvitation: async (p, email) => {
      await call(
        "DELETE",
        `/projects/${encodeURIComponent(p)}/invitations/${encodeURIComponent(email)}`,
      );
    },
  };
}
