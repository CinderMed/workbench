/**
 * The one-click fix of a TYPE_NEEDS_TRANSFORM finding (D7, #194). The type check gives the fix as a
 * structured field (`ResultFix`), never parsed from its message. A fix that needs nothing more is
 * applied at once: a conversion, or the only value map whose target is the element's type. The
 * others open the transform editor on the transform to complete: a quantity's unit, or the value
 * map to choose or create.
 */
import type { MappingRow, ProjectFile, ResultFix } from "@cindermed/model";
import { CAST_TYPES } from "../transforms/transform-form";

type CastType = (typeof CAST_TYPES)[number];
const isCastType = (to: string): to is CastType => (CAST_TYPES as readonly string[]).includes(to);

/** What the transform editor opens on, for a fix it completes. */
export interface SuggestedTransform {
  readonly kind: "valueMap" | "quantity";
  /** For a value map: the target the element needs; maps with it are listed first. */
  readonly mapTarget?: string;
  /** For a multiple-choice column: one repetition of the element per selected value. */
  readonly eachValue?: boolean;
}

export type FixPlan =
  | { readonly apply: MappingRow; readonly valueMapName?: string }
  | { readonly open: SuggestedTransform }
  | { readonly unknown: true };

/** How a fix changes the row: the row to save, the editor to open, or nothing this client knows. */
export function planFix(project: ProjectFile, row: MappingRow, fix: ResultFix): FixPlan {
  switch (fix.kind) {
    case "cast":
      // A conversion this client does not know is not guessed.
      return isCastType(fix.to)
        ? { apply: { ...row, transform: { kind: "cast", to: fix.to } } }
        : { unknown: true };
    case "quantity":
      return { open: { kind: "quantity" } };
    case "valueMap": {
      const eachValue = fix.eachValue === true;
      const maps = project.valueMaps.filter((m) => m.target === fix.target);
      const [only] = maps;
      if (maps.length !== 1 || only === undefined)
        return { open: { kind: "valueMap", mapTarget: fix.target, eachValue } };
      return {
        apply: {
          ...row,
          transform: { kind: "valueMap", valueMapId: only.id },
          ...(eachValue ? { repeat: { kind: "eachValue" } } : {}),
        },
        valueMapName: only.name,
      };
    }
  }
}
