import { describe, expect, it } from "vitest";
import type { Coding } from "../generated/project.js";
import { codingKey, codingsIn, isCoding } from "../terminology/codings.js";
import { at, check, instance, valueMap } from "./__tests__/helpers.js";
import { IntegrityCode } from "./index.js";

const terminology = (mutate: Parameters<typeof check>[0]) =>
  check(mutate).filter((r) => r.code.startsWith("TERMINOLOGY_"));

const LOINC = "http://loinc.org";

describe("rule 11: the terminology check of saved codes (E4)", () => {
  it("gives nothing for verified, manual and unchecked codes", () => {
    expect(
      terminology((p) => {
        const entry = at(valueMap(p, "vm_sites").entries, 0);
        entry.target = { system: LOINC, code: "1-8", verification: { status: "verified" } };
      }),
    ).toEqual([]);
    expect(terminology(() => undefined)).toEqual([]);
  });

  it("reports a code not found as an error and a display mismatch as a warning, where they are", () => {
    const results = terminology((p) => {
      at(valueMap(p, "vm_sites").entries, 0).target = {
        system: LOINC,
        code: "0000-0",
        verification: { status: "notFound", checkedAt: "2026-12-13T10:00:00Z" },
      };
      instance(p, "ins_obs").fixedValues?.push({
        path: "code",
        value: {
          type: "CodeableConcept",
          coding: {
            system: LOINC,
            code: "718-7",
            display: "Haemoglobin",
            verification: {
              status: "displayMismatch",
              serverDisplay: "Hemoglobin [Mass/volume] in Blood",
            },
          },
        },
      });
    });
    expect(results.map((r) => [r.severity, r.code, r.objectKind, r.id, r.field])).toEqual([
      [
        "warning",
        IntegrityCode.TERMINOLOGY_DISPLAY_MISMATCH,
        "instance",
        "ins_obs",
        "fixedValues.1.value.coding",
      ],
      [
        "error",
        IntegrityCode.TERMINOLOGY_CODE_NOT_FOUND,
        "valueMap",
        "vm_sites",
        "entries.0.target",
      ],
    ]);
    expect(results[0]?.message).toContain("Hemoglobin [Mass/volume] in Blood");
    expect(results[1]?.message).toContain("'0000-0' of http://loinc.org");
  });
});

describe("the codings of an object", () => {
  it("finds every Coding by its shape, and not a Quantity", () => {
    const coding: Coding = { system: LOINC, code: "718-7" };
    expect(isCoding(coding)).toBe(true);
    expect(isCoding({ value: 1, system: "http://unitsofmeasure.org", code: "g/dL" })).toBe(false);
    expect(isCoding({ system: LOINC })).toBe(false);
    expect(isCoding([coding])).toBe(false);
    expect(codingsIn({ a: [{ b: coding }, 3, null], c: coding })).toEqual([
      { coding, field: "a.0.b" },
      { coding, field: "c" },
    ]);
  });

  it("keys a Coding by what a server is asked: system, version, code and display", () => {
    const base = { system: LOINC, code: "718-7" };
    expect(codingKey({ ...base, verification: { status: "verified" } })).toBe(codingKey(base));
    expect(codingKey({ ...base, display: "Hb" })).not.toBe(codingKey(base));
    expect(codingKey({ ...base, version: "2.77" })).not.toBe(codingKey(base));
  });
});
