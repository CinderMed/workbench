/**
 * The "done when" of module 6 (specification, "Incremental module plan"; v0.8.0):
 *
 * - the 6 roles of the Metastra example are created from the UI (type, index, label,
 *   description, multiplicity, context, creation condition, fixed values, id rule), with the
 *   automatic references from the context;
 * - the MOTU relations are declared from the UI, and a reference across tables is created
 *   through them.
 *
 * Both run on the real R4 definitions (the role types, the elements the context fills, the
 * targets a Reference allows): FHIR_CORE_PACKAGES=1, as in the Unit tests job. The named slice of
 * Observation[0] (D4, module 7) and review statuses (A5, module 4) are not part of this module.
 */
import { MantineProvider } from "@mantine/core";
import {
  type FhirValue,
  type Instance,
  type MappingRow,
  type ProjectFile,
  isProjectFile,
} from "@cindermed/model";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { createReadStream } from "node:fs";
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { useState } from "react";
import { I18nextProvider } from "react-i18next";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { run } from "../../cli/src/cli";
import { loadDefinitions } from "../../../packages/fhir-packages/src/fhir-packages";
import { MappingGrid } from "./grid/MappingGrid";
import { createI18n } from "./i18n";
import { SourcePanel } from "./import/SourcePanel";
import { ProjectView } from "./local/LocalApp";
import { blobAccess } from "./storage/file-access";
import { LocalFileStore } from "./storage/local-file-store";
import type { Loaded } from "./storage/project-store";
import { mockLayout } from "./test-layout";
import type { BrowserDefinitions } from "./validation/index-fetch";
import { openDefinitions, validateAll } from "./validation/validate";

const enabled = process.env["FHIR_CORE_PACKAGES"] === "1";
const repoRoot = resolve(import.meta.dirname, "../../..");
const FIXTURES = join(repoRoot, "fixtures/fml-examples");
const work = join(repoRoot, ".tmp/done-when-module-6");
const SLOW = 300_000;

let restore: (() => void) | undefined;
beforeEach(() => {
  restore = mockLayout(4000);
});
afterEach(() => {
  cleanup();
  restore?.();
});

async function fixture(name: string): Promise<ProjectFile> {
  const document = JSON.parse(
    await readFile(join(FIXTURES, name, "project.json"), "utf8"),
  ) as unknown;
  if (!isProjectFile(document)) throw new Error(`${name}: not a project`);
  return document;
}

/** `cindermed` as bin.ts runs it, on this machine's files. */
async function cindermed(args: string[]): Promise<void> {
  const errors: string[] = [];
  const code = await run(args, {
    readFile: (path) => readFile(path, "utf8"),
    readChunks: (path) => createReadStream(path),
    exists: (path) =>
      access(path).then(
        () => true,
        () => false,
      ),
    stdout: () => undefined,
    stderr: (text) => errors.push(text),
    writeFile: async (path, data) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, data);
    },
    now: () => new Date(),
    version: "0.0.0-test",
    loadDefinitions,
  });
  if (code !== 0) throw new Error(`cindermed ${args[0] ?? ""}: ${errors.join("")}`);
}

/** Every string equal to a key replaced by its value, deep (ids that point to other objects). */
function renamed<T>(value: T, ids: ReadonlyMap<string, string>): T {
  const walk = (v: unknown): unknown =>
    typeof v === "string"
      ? (ids.get(v) ?? v)
      : Array.isArray(v)
        ? v.map(walk)
        : typeof v === "object" && v !== null
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
          : v;
  return walk(value) as T;
}

function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`missing: ${what}`);
  return value;
}

/** A store over a project in memory (download mode), and the latest project it holds. */
async function memoryStore(project: ProjectFile) {
  const store = new LocalFileStore(
    blobAccess({ name: "project.json", text: () => Promise.resolve(JSON.stringify(project)) }),
  );
  const loaded = await store.load();
  return { store, loaded };
}

/**
 * A role as the comparison sees it: no id, slices or review (module 7 and module 4); the id
 * rule with its defaults written out (`-`, hashed, 24 characters), as the files may or may not
 * write them; and every coding typed by hand marked `manual`, as the UI saves it until the
 * terminology checks of module 8.
 */
function comparableRole(role: Instance): unknown {
  const copy: Partial<Instance> = { ...role };
  delete copy.id;
  delete copy.slices;
  delete copy.review;
  if (role.idRule !== undefined)
    copy.idRule = { separator: "-", encoding: "hash", hashLength: 24, ...role.idRule };
  const manual = (value: FhirValue): FhirValue =>
    "coding" in value
      ? { ...value, coding: { verification: { status: "manual" }, ...value.coding } }
      : value;
  if (role.fixedValues !== undefined)
    copy.fixedValues = role.fixedValues.map((f) => ({ ...f, value: manual(f.value) }));
  return copy;
}

const isAuto = (m: MappingRow) => m.transform.kind === "reference" && m.transform.auto === true;
const referenceShape = (m: MappingRow) => ({
  instanceId: m.instanceId,
  path: m.path,
  transform: m.transform,
});
const byRoleAndPath = (a: { instanceId: string; path: string }, b: typeof a) =>
  `${a.instanceId}/${a.path}`.localeCompare(`${b.instanceId}/${b.path}`);

type Condition = NonNullable<Instance["createWhen"]>;

/** Sets the creation condition of the fixture through the guide: one rule per clause. */
async function guide(user: UserEvent, dialog: HTMLElement, condition: Condition | undefined) {
  if (condition === undefined) return;
  const clauses = condition.op === "and" ? condition.conditions : [condition];
  for (const [i, clause] of clauses.entries()) {
    const n = String(i + 1);
    await user.click(within(dialog).getByRole("button", { name: "+ Rule" }));
    if (!("columnId" in clause)) throw new Error("the guide sets column rules only");
    await user.selectOptions(within(dialog).getByLabelText(`Column of rule ${n}`), clause.columnId);
    await user.selectOptions(within(dialog).getByLabelText(`Operator of rule ${n}`), clause.op);
    if ("value" in clause && typeof clause.value === "string") {
      const field = within(dialog).getByLabelText(`Value of rule ${n}`);
      if (field instanceof HTMLSelectElement) await user.selectOptions(field, clause.value);
      else await user.type(field, clause.value);
    }
    if ("values" in clause) {
      const values = within(dialog).getByRole("group", { name: `Values of rule ${n}` });
      for (const value of clause.values) await user.click(within(values).getByLabelText(value));
    }
  }
}

/** Adds the fixture's fixed values, one group each, typed as by hand. */
async function fixedValues(user: UserEvent, dialog: HTMLElement, role: Instance) {
  for (const [i, fixed] of (role.fixedValues ?? []).entries()) {
    await user.click(within(dialog).getByRole("button", { name: "+ Fixed value" }));
    const group = within(dialog).getByRole("group", { name: `Fixed value ${String(i + 1)}` });
    await user.type(within(group).getByLabelText("Element"), fixed.path);
    await user.selectOptions(within(group).getByLabelText("Value type"), fixed.value.type);
    const value = fixed.value;
    if ("coding" in value) {
      await user.type(within(group).getByLabelText(/^Code system/), value.coding.system);
      await user.type(within(group).getByLabelText(/^Code\s*\*?$/), value.coding.code);
      if (value.coding.display !== undefined)
        await user.type(within(group).getByLabelText(/^Display/), value.coding.display);
    } else if ("value" in value) {
      await user.type(
        within(group).getByLabelText(new RegExp(`^Value \\(${value.type}\\)`)),
        String(value.value),
      );
    } else throw new Error(`fixed value of type ${value.type} not typed here`);
  }
}

/** The fixture's id rule, from the default one (role name, then the row key). */
async function idRule(user: UserEvent, dialog: HTMLElement, role: Instance, rowKey: string[]) {
  const parts = must(role.idRule, "id rule").parts;
  const literal = within(dialog).getByLabelText("Fixed text 1");
  await user.clear(literal);
  await user.type(literal, parts.flatMap((p) => ("literal" in p ? [p.literal] : [])).join(""));
  for (const part of parts)
    if ("columnId" in part && !rowKey.includes(part.columnId))
      await user.selectOptions(within(dialog).getByLabelText("+ Key column"), part.columnId);
}

describe.runIf(enabled)("module 6 is done (v0.8.0)", () => {
  let definitions: () => Promise<BrowserDefinitions>;

  beforeAll(async () => {
    await rm(work, { recursive: true, force: true });
    // The R4 definition index, as for `pnpm dev` (Metastra and MOTU are both R4).
    const index = join(work, "fhir-index");
    await cindermed(["fhir-index", join(FIXTURES, "metastra", "project.json"), "--out", index]);
    const fetch = (file: string) => readFile(join(index, file), "utf8");
    const opened = await openDefinitions(fetch);
    if (!("defs" in opened)) throw new Error(opened.message);
    definitions = () => Promise.resolve({ defs: opened.defs, fetch });
  }, SLOW);

  afterAll(async () => {
    await rm(work, { recursive: true, force: true });
  });

  it(
    "creates the 6 Metastra roles from the UI, with the automatic references from the context",
    async () => {
      const user = userEvent.setup();
      const metastra = await fixture("metastra");
      const [source] = metastra.sources;
      const rowKey = source.rowKey ?? [];
      // The table, its columns and value maps; no role, no row.
      const start: ProjectFile = { ...metastra, instances: [], mappings: [] };
      const { store, loaded } = await memoryStore(start);
      let latest: Loaded = loaded;
      function Harness() {
        const [state, setState] = useState(loaded);
        return (
          <ProjectView
            project={state.project}
            versions={state.versions}
            store={store}
            onLoaded={(next) => {
              latest = next;
              setState(next);
            }}
            validator={async (p) => validateAll(p, await definitions())}
            definitions={definitions}
          />
        );
      }
      render(
        <I18nextProvider i18n={createI18n()}>
          <MantineProvider>
            <Harness />
          </MantineProvider>
        </I18nextProvider>,
      );
      await user.click(screen.getByRole("tab", { name: /Roles/ }));

      const ids = new Map<string, string>();
      for (const role of metastra.instances) {
        await user.click(screen.getByRole("button", { name: "Add role" }));
        const dialog = await screen.findByRole("dialog");
        await user.type(
          await within(dialog).findByRole("combobox", { name: /Resource type/ }),
          role.resourceType,
        );
        await user.click(await within(dialog).findByRole("option", { name: role.resourceType }));
        const index = within(dialog).getByLabelText("Index");
        await user.clear(index);
        await user.type(index, String(role.index));
        await user.type(within(dialog).getByLabelText("Label"), role.label ?? "");
        if (role.description !== undefined)
          await user.type(within(dialog).getByLabelText("Description"), role.description);

        // Multiplicity: the group starts from the row key.
        if (role.multiplicity.kind === "perGroup") {
          await user.click(within(dialog).getByText("1 per group of key columns"));
          const group = within(dialog).getByRole("group", { name: "Key columns of the group" });
          for (const id of role.multiplicity.groupBy)
            if (!rowKey.includes(id)) {
              const name = must(
                source.columns.find((c) => c.id === id),
                "group column",
              ).name;
              await user.click(within(group).getByLabelText(name));
            }
        }
        // Context: proposed when there is one candidate; set as the fixture has it.
        const patient = within(dialog).getByLabelText<HTMLSelectElement>("Patient of the context");
        const encounter = within(dialog).getByLabelText<HTMLSelectElement>(
          "Encounter of the context",
        );
        const wanted = renamed(role.context ?? {}, ids);
        if (patient.value !== (wanted.patientInstanceId ?? ""))
          await user.selectOptions(patient, wanted.patientInstanceId ?? "");
        if (encounter.value !== (wanted.encounterInstanceId ?? ""))
          await user.selectOptions(encounter, wanted.encounterInstanceId ?? "");

        await guide(user, dialog, role.createWhen);
        await fixedValues(user, dialog, role);
        await idRule(user, dialog, role, rowKey);

        // The automatic references the dialog announces, before saving.
        const announced = within(dialog).queryByRole("group", { name: "Automatic references" });
        if (role.context !== undefined) expect(announced).not.toBeNull();

        await user.click(within(dialog).getByRole("button", { name: "Save" }));
        await waitFor(() => {
          expect(screen.queryByRole("dialog")).toBeNull();
        });
        const made = must(latest.project.instances.at(-1), "role");
        ids.set(role.id, made.id);
        const back = new Map([...ids].map(([fixtureId, id]) => [id, fixtureId]));
        expect(comparableRole(renamed(made, back))).toEqual(comparableRole(role));
      }

      // The automatic references: those of the fixture, made from the contexts alone.
      const back = new Map([...ids].map(([fixtureId, id]) => [id, fixtureId]));
      const saved = latest.project.mappings.map((m) => referenceShape(renamed(m, back)));
      expect(saved.sort(byRoleAndPath)).toEqual(
        metastra.mappings.filter(isAuto).map(referenceShape).sort(byRoleAndPath),
      );
      expect(latest.project.mappings.every(isAuto)).toBe(true);
      // Condition[1] has the visit in its context, but its id (patient_id) does not say which
      // visit: no encounter reference (F3), as in the fixture.
      expect(saved.some((m) => m.instanceId === "ins_cond1" && m.path === "encounter")).toBe(false);

      // The reference graph draws them dashed.
      const graph = screen.getByRole("group", { name: "Reference graph" });
      expect(within(graph).getAllByRole("button")).toHaveLength(6);
      expect(graph.querySelectorAll("path[data-auto]")).toHaveLength(7);
    },
    SLOW,
  );

  it(
    "declares the MOTU relations from the UI and creates a reference across tables through them",
    async () => {
      const user = userEvent.setup();
      const motu = await fixture("motu");
      // The tables, roles and rows of columns; no relation and no reference row.
      const start: ProjectFile = {
        ...motu,
        sourceRelations: [],
        mappings: motu.mappings.filter((m) => m.transform.kind !== "reference"),
      };
      for (const s of start.sources) delete s.sections;
      const { store, loaded } = await memoryStore(start);
      let latest: Loaded = loaded;
      let show: (next: Loaded) => void = () => undefined;
      // The Source tab and the grid over one store, as the signed-in app shows them.
      function Harness() {
        const [state, setState] = useState(loaded);
        show = setState;
        const onLoaded = (next: Loaded) => {
          latest = next;
          setState(next);
        };
        return (
          <>
            <SourcePanel
              project={state.project}
              versions={state.versions}
              store={store}
              onLoaded={onLoaded}
              canEdit
            />
            <MappingGrid
              project={state.project}
              versions={state.versions}
              store={store}
              onLoaded={onLoaded}
              definitions={definitions}
            />
          </>
        );
      }
      render(
        <I18nextProvider i18n={createI18n()}>
          <MantineProvider>
            <Harness />
          </MantineProvider>
        </I18nextProvider>,
      );
      act(() => {
        show(latest);
      });

      // 1. The relations, in the Source tab: the pairs are proposed from the key and the names.
      const name = (id: string) =>
        must(
          motu.sources.find((s) => s.id === id),
          "table",
        ).name;
      const ids = new Map<string, string>();
      for (const relation of motu.sourceRelations ?? []) {
        await user.click(screen.getByRole("button", { name: "Add a relation" }));
        const dialog = await screen.findByRole("dialog", { name: "New relation between tables" });
        await user.selectOptions(
          within(dialog).getByRole("combobox", { name: "Table that points" }),
          relation.from.sourceId,
        );
        await user.selectOptions(
          within(dialog).getByRole("combobox", { name: "Table pointed to" }),
          relation.to.sourceId,
        );
        await user.click(within(dialog).getByRole("button", { name: "Save" }));
        await waitFor(() => {
          expect(screen.queryByRole("dialog")).toBeNull();
        });
        const made = must(latest.project.sourceRelations?.at(-1), "relation");
        ids.set(relation.id, made.id);
        expect({ ...made, id: relation.id }).toEqual(relation);
        expect(
          screen.getByRole("table", { name: "Relations between tables" }).textContent,
        ).toContain(name(relation.from.sourceId));
      }

      // 2. In the grid of Fall: the fall's stay, through the relation proposed.
      const fallStay = must(
        motu.mappings.find((m) => m.id === "map_09"),
        "R-009",
      );
      await user.click(
        within(screen.getByRole("radiogroup", { name: "Tables" })).getByLabelText("Fall"),
      );
      await user.click(screen.getByRole("button", { name: "Add reference row" }));
      const dialog = await screen.findByRole("dialog", { name: /Reference row R-/ });
      await user.type(within(dialog).getByLabelText(/^Element/), fallStay.path);
      // The R4 definitions say what AdverseEvent.encounter allows.
      expect(await within(dialog).findByText("The element allows: Encounter.")).toBeTruthy();
      await user.selectOptions(within(dialog).getByLabelText("Points to"), "ins_encounter0");
      expect(within(dialog).getByLabelText<HTMLSelectElement>(/^Relation/).value).toBe(
        ids.get("rel_fall_stay"),
      );
      await user.click(within(dialog).getByRole("button", { name: "Save" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      const back = new Map([...ids].map(([fixtureId, id]) => [id, fixtureId]));
      const row = renamed(must(latest.project.mappings.at(-1), "reference row"), back);
      expect({ ...row, id: fallStay.id, code: fallStay.code }).toEqual(fallStay);
    },
    SLOW,
  );
});
