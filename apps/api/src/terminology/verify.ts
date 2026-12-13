/**
 * The terminology check of saved codes (E4, specification "When a code is saved the API runs
 * `lookup` and updates `verification.status`"). Before a write, every Coding of the changed objects
 * is compared with the object as stored:
 *
 * - unchanged (same system, version, code and display): it keeps the stored verification, whatever
 *   the client sent;
 * - new or changed, in a system the server serves: looked up. Found with the same display
 *   (compared after NFC, trim, collapsed spaces, case-insensitive) → `verified`; with another →
 *   `displayMismatch` and the server's display in `serverDisplay`; an empty display or version is
 *   filled from the server (E4: system, code, display and version saved). Not found → `notFound`;
 * - new or changed, in a system the server does not serve: `manual` stays, any other status the
 *   client sent is dropped, since only the server checks codes.
 *
 * Lookups run before the write's transaction, a few at a time and within a time budget. A code
 * not answered in time, or while the providers are down, is saved unverified: the save never fails
 * because of the terminology server. The validator only reads the result (rule 11).
 */
import { type Coding, type ProjectFile, codingKey, codingsIn } from "@cindermed/model";
import type { TerminologyService } from "@cindermed/terminology";
import { objectValue } from "../projects/repository.js";
import type { VersionedChange } from "../projects/versioned-change.js";

/** At most this many lookups at once. */
const CONCURRENCY = 8;
/** The time all the lookups of one write may take; the codes left are saved unverified. */
export const VERIFY_BUDGET = 8000;

export interface VerifyOptions {
  readonly service?: TerminologyService | undefined;
  readonly now?: () => Date;
  readonly budget?: number;
}

type Verification = NonNullable<Coding["verification"]>;

const comparable = (text: string): string =>
  text.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();

/** True when a change writes a value with at least one Coding: only those need the check. */
export function hasCodings(changes: readonly VersionedChange[]): boolean {
  return changes.some((c) => c.op !== "delete" && codingsIn(c.value).length > 0);
}

/** The changes with the verification of their Codings decided (new values; the input is kept). */
export async function verifyChanges(
  changes: readonly VersionedChange[],
  stored: ProjectFile | undefined,
  options: VerifyOptions = {},
): Promise<VersionedChange[]> {
  const { service } = options;
  const now = options.now ?? (() => new Date());
  const deadline = Date.now() + (options.budget ?? VERIFY_BUDGET);
  const pending = new Map<string, Coding[]>();

  const decided = changes.map((change) => {
    if (change.op === "delete" || codingsIn(change.value).length === 0) return change;
    const before =
      change.op === "update" && stored !== undefined && change.kind !== "project"
        ? objectValue(stored, change.kind, change.id)?.data
        : undefined;
    const known = new Map<string, Verification | undefined>();
    for (const { coding } of codingsIn(before))
      if (!known.has(codingKey(coding))) known.set(codingKey(coding), coding.verification);

    const value = structuredClone(change.value);
    for (const found of codingsIn(value)) {
      const coding = found.coding;
      const key = codingKey(coding);
      if (known.has(key)) {
        const verification = known.get(key);
        if (verification === undefined) delete coding.verification;
        else coding.verification = verification;
      } else if (service?.systems.includes(coding.system) === true) {
        const lookup = `${coding.system}\u001f${coding.code}`;
        pending.set(lookup, [...(pending.get(lookup) ?? []), coding]);
      } else if (coding.verification?.status !== "manual") {
        delete coding.verification;
      }
    }
    return { ...change, value } as VersionedChange;
  });

  if (service !== undefined && pending.size > 0) {
    const queue = [...pending.values()];
    const worker = async () => {
      for (let codings = queue.shift(); codings !== undefined; codings = queue.shift())
        await check(service, codings, deadline, now);
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  }
  return decided;
}

/** Looks one code up and writes the answer into each Coding that has it. */
async function check(
  service: TerminologyService,
  codings: readonly Coding[],
  deadline: number,
  now: () => Date,
): Promise<void> {
  const [first] = codings;
  if (first === undefined) return;
  const left = deadline - Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const answer =
    left <= 0
      ? undefined
      : await Promise.race([
          service.lookup(first.system, first.code),
          new Promise<undefined>((resolve) => {
            timer = setTimeout(() => {
              resolve(undefined);
            }, left);
          }),
        ]).catch(() => undefined);
  clearTimeout(timer);
  const checkedAt = now().toISOString();
  for (const coding of codings) {
    if (answer === undefined) {
      // No answer (providers down, budget spent): saved unverified, checked on a later save.
      delete coding.verification;
    } else if (!answer.found) {
      coding.verification = { status: "notFound", checkedAt };
    } else {
      const server = answer.coding;
      if (coding.version === undefined && server.version !== undefined)
        coding.version = server.version;
      if ((coding.display ?? "").trim() === "" && server.display !== undefined)
        coding.display = server.display;
      coding.verification =
        server.display === undefined ||
        comparable(coding.display ?? "") === comparable(server.display)
          ? { status: "verified", checkedAt }
          : { status: "displayMismatch", checkedAt, serverDisplay: server.display };
    }
  }
}
