import { MantineProvider } from "@mantine/core";
import { type ProjectFile, isProjectFile } from "@cindermed/model";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import motuProject from "../../../../fixtures/fml-examples/motu/project.json";
import { createI18n } from "../i18n";
import { type FmlTable, FmlView } from "./FmlView";

afterEach(cleanup);

const project = ((): ProjectFile => {
  const copy = JSON.parse(JSON.stringify(motuProject)) as unknown;
  if (!isProjectFile(copy)) throw new Error("not a project");
  return copy;
})();
const [a, b, c] = project.mappings;
if (a === undefined || b === undefined || c === undefined) throw new Error("fixture changed");

const tables: FmlTable[] = [
  {
    source: "MotuPatient",
    fml: [
      'map "http://x/StructureMap/MotuPatient" = `MotuPatient`',
      "",
      "group MotuPatient(source src : Row, target tgt : Patient) {",
      `  // ${a.code}`,
      `  src.sex as v -> tgt.gender = translate(v, 'http://x/sex', 'code') "${a.code}";`,
      `  src.birth as v -> tgt.birthDate = v "${b.code}";`,
      "}",
      "",
    ].join("\n"),
    rules: [
      { from: 4, to: 5, rule: a.code, mappingId: a.id },
      { from: 6, to: 6, rule: b.code, mappingId: b.id },
    ],
  },
  {
    source: "Fall",
    fml: `group Fall(source src : Row, target tgt : Encounter) {\n  src.start as v -> tgt.period = v "${c.code}";\n}\n`,
    rules: [{ from: 2, to: 2, rule: c.code, mappingId: c.id }],
  },
];

function show(focus?: { mappingId: string; nonce: number }) {
  const onGoToRow = vi.fn();
  const view = (f?: { mappingId: string; nonce: number }) => (
    <I18nextProvider i18n={createI18n()}>
      <MantineProvider>
        <FmlView project={project} tables={tables} focus={f} onGoToRow={onGoToRow} />
      </MantineProvider>
    </I18nextProvider>
  );
  const { rerender } = render(view(focus));
  return {
    onGoToRow,
    rerender: (f?: { mappingId: string; nonce: number }) => {
      rerender(view(f));
    },
  };
}

const lines = () => {
  const pre = screen.getByLabelText(/^FML map of table/);
  return [...pre.querySelectorAll<HTMLElement>("[data-line]")];
};

describe("the FML view (G6)", () => {
  it("shows the first table's map, read only, with line numbers and highlighting", () => {
    show();
    const pre = screen.getByLabelText("FML map of table MotuPatient");
    expect(lines()).toHaveLength(7);
    expect(pre.textContent).toContain("tgt.gender = translate(v, 'http://x/sex', 'code')");
    expect(pre.querySelector("[data-line='1']")?.textContent).toContain("1map");
    expect(
      screen.getByText("Generated code, read only: change the mapping to change it."),
    ).toBeTruthy();
  });

  it("starts each row's rules with its code, which shows the row in the grid", async () => {
    const { onGoToRow } = show();
    const user = userEvent.setup();
    // One link per run of lines of a row: the comment and the rule of a are one run.
    expect(screen.getAllByRole("button", { name: /^Show row .* in the grid$/ })).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: `Show row ${b.code} in the grid` }));
    expect(onGoToRow).toHaveBeenCalledWith(b.id);
  });

  it("switches tables, and follows a row asked for from the grid to its table", async () => {
    const { rerender } = show();
    const user = userEvent.setup();
    await user.click(screen.getByRole("radio", { name: "Fall.map" }));
    expect(screen.getByLabelText("FML map of table Fall")).toBeTruthy();

    rerender({ mappingId: a.id, nonce: 1 });
    expect(screen.getByLabelText("FML map of table MotuPatient")).toBeTruthy();
    const marked = lines()
      .filter((line) => line.dataset["highlighted"] === "true")
      .map((line) => line.dataset["line"]);
    expect(marked).toEqual(["4", "5"]);

    // Asked again for another row: its table again, even after choosing another one.
    await user.click(screen.getByRole("radio", { name: "MotuPatient.map" }));
    rerender({ mappingId: c.id, nonce: 2 });
    expect(screen.getByLabelText("FML map of table Fall")).toBeTruthy();
  });

  it("says when a row asked for writes no rule of its own", () => {
    const other = project.mappings[3];
    if (other === undefined) throw new Error("fixture changed");
    show({ mappingId: other.id, nonce: 1 });
    expect(
      screen.getByText(`Row ${other.code} writes no rule of its own in the FML.`),
    ).toBeTruthy();
  });
});
