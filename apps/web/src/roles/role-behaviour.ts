/**
 * How a role behaves (C2–C4, #28–#30): how many resources it makes for each record, the Patient
 * and Encounter roles of its context, and when it is created. The creation condition is edited as
 * a guided list of rules joined by "all" or "any"; a condition the guide cannot show (nested
 * groups, `not`, an expression) is kept as it is and shown in words, never changed silently.
 */
import type { Condition, Instance, ProjectFile, Source } from "@cindermed/model";

export type RuleOp = "notEmpty" | "empty" | "equals" | "notEquals" | "in" | "notIn";
export const RULE_OPS: readonly RuleOp[] = [
  "notEmpty",
  "empty",
  "equals",
  "notEquals",
  "in",
  "notIn",
];

/** One rule of the guide: a column, an operator and, for some operators, values. */
export interface Rule {
  readonly columnId: string;
  readonly op: RuleOp;
  /** One value for equals/notEquals, one or more for in/notIn, none otherwise. */
  readonly values: readonly string[];
}

export interface Guided {
  readonly combine: "all" | "any";
  readonly rules: readonly Rule[];
}

export const takesValues = (op: RuleOp): "none" | "one" | "many" =>
  op === "equals" || op === "notEquals" ? "one" : op === "in" || op === "notIn" ? "many" : "none";

function ruleOf(condition: Condition): Rule | undefined {
  switch (condition.op) {
    case "notEmpty":
    case "empty":
      return { columnId: condition.columnId, op: condition.op, values: [] };
    case "equals":
    case "notEquals":
      return { columnId: condition.columnId, op: condition.op, values: [condition.value] };
    case "in":
    case "notIn":
      return { columnId: condition.columnId, op: condition.op, values: condition.values };
    default:
      return undefined;
  }
}

/**
 * The guide's form of a condition: none means "always"; one rule, or rules joined by and / or.
 * `undefined` when the guide cannot show it (nested groups, `not`, an expression).
 */
export function guidedOf(condition: Condition | undefined): Guided | undefined {
  if (condition === undefined) return { combine: "all", rules: [] };
  const single = ruleOf(condition);
  if (single !== undefined) return { combine: "all", rules: [single] };
  if (condition.op === "and" || condition.op === "or") {
    const rules = condition.conditions.map(ruleOf);
    if (rules.some((r) => r === undefined)) return undefined;
    return { combine: condition.op === "and" ? "all" : "any", rules: rules as Rule[] };
  }
  return undefined;
}

function conditionOf(rule: Rule): Condition {
  const [first, ...rest] = rule.values;
  switch (rule.op) {
    case "notEmpty":
    case "empty":
      return { op: rule.op, columnId: rule.columnId };
    case "equals":
    case "notEquals":
      return { op: rule.op, columnId: rule.columnId, value: first ?? "" };
    case "in":
    case "notIn":
      return { op: rule.op, columnId: rule.columnId, values: [first ?? "", ...rest] };
  }
}

/** The condition the guide stands for: undefined (always), one rule, or and / or of the rules. */
export function conditionOfGuided(guided: Guided): Condition | undefined {
  const [first, second, ...rest] = guided.rules.map(conditionOf);
  if (first === undefined) return undefined;
  if (second === undefined) return first;
  return { op: guided.combine === "all" ? "and" : "or", conditions: [first, second, ...rest] };
}

export type RuleIssue = "columnMissing" | "columnOtherTable" | "valueMissing" | "valueRepeated";

/** Whether a rule can be saved: a column of the role's table, and the values its operator needs. */
export function ruleIssue(rule: Rule, source: Source | undefined): RuleIssue | undefined {
  if (rule.columnId === "") return "columnMissing";
  if (source?.columns.some((c) => c.id === rule.columnId) !== true) return "columnOtherTable";
  const values = rule.values.map((v) => v.trim());
  const needs = takesValues(rule.op);
  if (needs !== "none" && (values.length === 0 || values.some((v) => v === "")))
    return "valueMissing";
  if (new Set(values).size !== values.length) return "valueRepeated";
  return undefined;
}

export type MultiplicityKind = "perRow" | "perGroup";

export interface MultiplicityForm {
  readonly kind: MultiplicityKind | "perValue";
  /** perGroup: the key columns, in order. */
  readonly groupBy: readonly string[];
  /** perValue (V2): kept as it is. */
  readonly columnId?: string;
}

export function multiplicityForm(m: Instance["multiplicity"]): MultiplicityForm {
  switch (m.kind) {
    case "perRow":
      return { kind: "perRow", groupBy: [] };
    case "perGroup":
      return { kind: "perGroup", groupBy: m.groupBy };
    case "perValue":
      return { kind: "perValue", groupBy: [], columnId: m.columnId };
  }
}

export type MultiplicityIssue = "groupEmpty" | "groupOtherTable";

export function multiplicityIssue(
  form: MultiplicityForm,
  source: Source | undefined,
): MultiplicityIssue | undefined {
  if (form.kind !== "perGroup") return undefined;
  if (form.groupBy.length === 0) return "groupEmpty";
  if (form.groupBy.some((id) => source?.columns.some((c) => c.id === id) !== true))
    return "groupOtherTable";
  return undefined;
}

export function multiplicityOf(form: MultiplicityForm): Instance["multiplicity"] {
  if (form.kind === "perGroup") {
    const [first, ...rest] = form.groupBy;
    return { kind: "perGroup", groupBy: [first ?? "", ...rest] };
  }
  if (form.kind === "perValue") return { kind: "perValue", columnId: form.columnId ?? "" };
  return { kind: "perRow" };
}

/**
 * A group's key columns from the columns checked: the ones already there keep their order, new
 * ones follow in the table's order (as the row key, B11).
 */
export function chosenGroup(
  source: Source | undefined,
  before: readonly string[],
  checked: ReadonlySet<string>,
): string[] {
  const kept = before.filter((id) => checked.has(id));
  const added = (source?.columns ?? [])
    .map((c) => c.id)
    .filter((id) => checked.has(id) && !kept.includes(id));
  return [...kept, ...added];
}

/** The roles that can be a context: Patient roles for the patient, Encounter roles for the encounter. */
export function contextChoices(project: ProjectFile, roleId: string | undefined) {
  const of = (type: string) =>
    project.instances.filter((i) => i.resourceType === type && i.id !== roleId);
  return { patients: of("Patient"), encounters: of("Encounter") };
}

/**
 * The context proposed for a new role: the only Patient role, and the only Encounter role, when
 * there is exactly one (and the new role is not itself of that type).
 */
export function proposedContext(
  project: ProjectFile,
  resourceType: string,
): { patientInstanceId?: string; encounterInstanceId?: string } {
  const { patients, encounters } = contextChoices(project, undefined);
  const [patient, ...otherPatients] = patients;
  const [encounter, ...otherEncounters] = encounters;
  return {
    ...(resourceType !== "Patient" && patient !== undefined && otherPatients.length === 0
      ? { patientInstanceId: patient.id }
      : {}),
    ...(resourceType !== "Encounter" &&
    resourceType !== "Patient" &&
    encounter !== undefined &&
    otherEncounters.length === 0
      ? { encounterInstanceId: encounter.id }
      : {}),
  };
}
