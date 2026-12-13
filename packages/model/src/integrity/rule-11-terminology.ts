// Rule 11: the result of the terminology check (E4). The API looks a code up when it is saved and
// writes the answer into the Coding's `verification`; this rule reads that answer and never calls
// the network. A code the server does not know is an error (TERMINOLOGY_CODE_NOT_FOUND): the
// resource would carry a code no system has. A display that is not the server's is a warning
// (TERMINOLOGY_DISPLAY_MISMATCH): the code is right, its text is the mapper's. `verified`, `manual`
// and codes never checked give no result.
import type { ValidationResult } from "../validation-result.js";
import { codingsIn } from "../terminology/codings.js";
import { IntegrityCode } from "./codes.js";
import type { Owner, ProjectIndex } from "./project-index.js";
import { error, warning } from "./result.js";

function check(owner: Owner, name: string, value: unknown): ValidationResult[] {
  return codingsIn(value).flatMap(({ coding, field }) => {
    const status = coding.verification?.status;
    const code = `'${coding.code}' of ${coding.system}`;
    if (status === "notFound")
      return [
        error(
          IntegrityCode.TERMINOLOGY_CODE_NOT_FOUND,
          owner,
          field,
          `${name}: the terminology server has no code ${code}`,
        ),
      ];
    if (status === "displayMismatch") {
      const server = coding.verification?.serverDisplay;
      return [
        warning(
          IntegrityCode.TERMINOLOGY_DISPLAY_MISMATCH,
          owner,
          field,
          `${name}: the display of code ${code} is not the terminology server's` +
            (server === undefined ? "" : ` ('${server}')`),
        ),
      ];
    }
    return [];
  });
}

export function checkTerminology(index: ProjectIndex): ValidationResult[] {
  const { project } = index;
  return [
    ...project.sources.flatMap((source) =>
      source.columns.flatMap((column) =>
        check(
          { objectKind: "column", id: column.id },
          `column '${column.name}' of table '${source.name}'`,
          column,
        ),
      ),
    ),
    ...project.instances.flatMap((role) =>
      check(
        { objectKind: "instance", id: role.id },
        `role ${role.resourceType}[${String(role.index)}]`,
        role,
      ),
    ),
    ...project.mappings.flatMap((row) =>
      check({ objectKind: "mapping", id: row.id }, `row ${row.code}`, row),
    ),
    ...project.valueMaps.flatMap((map) =>
      check({ objectKind: "valueMap", id: map.id }, `value map '${map.name}'`, map),
    ),
  ];
}
