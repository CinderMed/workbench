/**
 * A role in words for the Roles table (screen 6): how many resources it makes and when it is
 * created. The creation condition is written as the mapping table writes it (@cindermed/fml),
 * including the value actions that skip the resource.
 */
import { type ColumnNames, type Identifier, roleCondition } from "@cindermed/fml";
import type { Id, Instance, ProjectFile } from "@cindermed/model";

/** The names the condition texts use; a missing column reads "unknown column <id>". */
function columnNames(project: ProjectFile): ColumnNames {
  const names = new Map<Id, { element: Identifier; name: string }>();
  for (const source of project.sources)
    for (const column of source.columns)
      names.set(column.id, { element: column.name as Identifier, name: column.name });
  return names;
}

const columnName = (project: ProjectFile, id: string) =>
  project.sources.flatMap((s) => s.columns).find((c) => c.id === id)?.name;

export type MultiplicityText =
  | { readonly kind: "perRow" }
  | { readonly kind: "perGroup"; readonly columns: string }
  | { readonly kind: "perValue"; readonly column: string };

/** How many resources a role makes for each record, with the column names it reads. */
export function multiplicityText(project: ProjectFile, role: Instance): MultiplicityText {
  const m = role.multiplicity;
  const name = (id: string) => columnName(project, id) ?? id;
  switch (m.kind) {
    case "perRow":
      return { kind: "perRow" };
    case "perGroup":
      return { kind: "perGroup", columns: m.groupBy.map(name).join(" + ") };
    case "perValue":
      return { kind: "perValue", column: name(m.columnId) };
  }
}

/** When a role is created, in words; `undefined` when it always is. */
export function createWhenText(project: ProjectFile, role: Instance): string | undefined {
  return roleCondition(project, role, columnNames(project), [])?.text;
}
