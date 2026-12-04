import {
  Alert,
  Badge,
  Button,
  CloseButton,
  Group,
  Modal,
  NativeSelect,
  NumberInput,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import type { FhirDefinitions } from "@cindermed/fhir-defs";
import { type Instance, type ProjectFile, objectKey } from "@cindermed/model";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { roleName } from "../grid/rows";
import { AutoReferencesPreview } from "../references/AutoReferencesPreview";
import { ReferenceGraph } from "../references/ReferenceGraph";
import { loadContextElements } from "../references/load-targets";
import { type ContextElements, autoReferences } from "../references/reference-logic";
import type { Loaded, ProjectStore, StoreChange, StoreResult } from "../storage/project-store";
import { describeDiscriminator, rowsUsingSlice, slicePath, withoutSlice } from "../slices/slices";
import { ROLE_COLOR } from "../theme";
import type { BrowserDefinitions } from "../validation/index-fetch";
import { profilesFor, resourceTypes, roleTypeIssue } from "./role-catalog";
import { defaultIdRule, describeIdRule, nextIndex, rowsUsing } from "./role-defaults";
import { createWhenText, multiplicityText } from "./role-text";
import { type Behaviour, RoleBehaviour } from "./RoleBehaviour";
import { RoleValuesIds } from "./RoleValuesIds";
import {
  type FixedDraft,
  type IdRuleForm,
  fixedDraftOf,
  fixedIssues,
  fixedValuesOf,
  idRuleFormOf,
  idRuleIssues,
  idRuleOf,
} from "./role-values-ids";
import {
  conditionOfGuided,
  guidedOf,
  multiplicityForm,
  multiplicityIssue,
  multiplicityOf,
  proposedContext,
  ruleIssue,
} from "./role-behaviour";

type Slice = NonNullable<Instance["slices"]>[number];

export interface RolesPanelProps {
  readonly project: ProjectFile;
  readonly versions: ReadonlyMap<string, string>;
  readonly store: Pick<ProjectStore, "apply" | "newId">;
  readonly onLoaded: (loaded: Loaded) => void;
  /** The FHIR definitions: resource types and profiles to choose from (C1). */
  readonly definitions?: () => Promise<BrowserDefinitions>;
}

interface Form {
  /** The role being edited, or undefined for a new one. */
  readonly role?: Instance;
  readonly resourceType: string;
  /** The index as typed: empty while the field is cleared to type another one. */
  readonly index: number | "";
  /** Whether the index was typed by hand (otherwise it follows the resource type). */
  readonly indexTouched: boolean;
  readonly label: string;
  readonly description: string;
  /** The profile's canonical URL, or empty for the base resource. */
  readonly profile: string;
  readonly sourceId: string;
  /** Multiplicity, context and creation condition (C2–C4). */
  readonly behaviour: Behaviour;
  /** Whether the context was chosen by hand (otherwise a new role's follows its type). */
  readonly contextTouched: boolean;
  /** Fixed values (C5). */
  readonly fixed: readonly FixedDraft[];
  /** The id rule as edited (C6); used once `idRuleFollows` is false. */
  readonly idRule: IdRuleForm;
  /** Whether the id rule is the default one, following the type, index and table. */
  readonly idRuleFollows: boolean;
  /** Whether the id rule was edited here; otherwise the role's own is saved back unchanged. */
  readonly idRuleEdited: boolean;
  readonly error?: string;
}

/**
 * The roles of the project (C1, #27; screen 6): each role's resource type (from the FHIR version's
 * list), index, label, optional profile, description and table, with a default id rule from the
 * table's row key, and how many resources it makes and when. The role's named slices (D4), added
 * from the path picker, are listed and can be deleted.
 */
export function RolesPanel({ project, versions, store, onLoaded, definitions }: RolesPanelProps) {
  const { t } = useTranslation();
  const [defs, setDefs] = useState<FhirDefinitions>();
  useEffect(() => {
    let current = true;
    void definitions?.().then((found) => {
      if (current && "defs" in found) setDefs(found.defs);
    });
    return () => {
      current = false;
    };
  }, [definitions]);
  const [filter, setFilter] = useState("");
  const [form, setForm] = useState<Form | undefined>();
  /** The elements the form's context fills (F2), by resource type and profile. */
  const [elements, setElements] = useState<{
    readonly key: string;
    readonly value: ContextElements | undefined;
  }>();
  const typeKey =
    form === undefined ? undefined : `${form.resourceType.trim()}|${form.profile.trim()}`;
  useEffect(() => {
    if (typeKey === undefined || definitions === undefined) return;
    let current = true;
    const [resourceType = "", profile = ""] = typeKey.split("|");
    void definitions().then(async (found) => {
      const value =
        "defs" in found
          ? await loadContextElements(found, {
              resourceType,
              ...(profile === "" ? {} : { profile }),
            })
          : undefined;
      if (current) setElements({ key: typeKey, value });
    });
    return () => {
      current = false;
    };
  }, [typeKey, definitions]);
  /** `null` while loading; `undefined` without definitions or for a type they do not have. */
  const formElements =
    definitions === undefined
      ? undefined
      : elements !== undefined && elements.key === typeKey
        ? elements.value
        : null;
  const [deleting, setDeleting] = useState<Instance | undefined>();
  const [deletingSlice, setDeletingSlice] = useState<
    { readonly role: Instance; readonly slice: Slice } | undefined
  >();
  const [notice, setNotice] = useState<string | undefined>();
  const sources = new Map(project.sources.map((s) => [s.id, s.name]));
  const needle = filter.trim().toLowerCase();
  const shown = project.instances.filter(
    (role) =>
      needle === "" ||
      [roleName(role), role.description ?? "", sources.get(role.sourceId) ?? ""].some((text) =>
        text.toLowerCase().includes(needle),
      ),
  );

  const failure = (result: Exclude<StoreResult, { ok: true }>): string => {
    if (result.reason === "invalid") return result.results.map((r) => r.message).join("; ");
    if (result.reason === "conflict") {
      onLoaded(result.current);
      return t("grid.conflict");
    }
    return t("grid.notSaved", { message: result.message });
  };

  const openNew = () => {
    const sourceId = project.sources[0].id;
    setForm({
      resourceType: "",
      index: 0,
      indexTouched: false,
      label: "",
      description: "",
      profile: "",
      sourceId,
      behaviour: {
        multiplicity: { kind: "perRow", groupBy: [] },
        patient: "",
        encounter: "",
        guided: { combine: "all", rules: [] },
      },
      contextTouched: false,
      fixed: [],
      idRule: idRuleFormOf(undefined),
      idRuleFollows: true,
      idRuleEdited: false,
    });
  };
  const openEdit = (role: Instance) => {
    setForm({
      role,
      resourceType: role.resourceType,
      index: role.index,
      indexTouched: true,
      label: role.label ?? "",
      description: role.description ?? "",
      profile: role.profile ?? "",
      sourceId: role.sourceId,
      behaviour: {
        multiplicity: multiplicityForm(role.multiplicity),
        patient: role.context?.patientInstanceId ?? "",
        encounter: role.context?.encounterInstanceId ?? "",
        guided: guidedOf(role.createWhen),
      },
      contextTouched: true,
      fixed: (role.fixedValues ?? []).map(fixedDraftOf),
      idRule: idRuleFormOf(role.idRule),
      // The id rule follows the role while it is still the default one.
      idRuleFollows:
        JSON.stringify(role.idRule) ===
        JSON.stringify(defaultIdRule(project, role.sourceId, role.resourceType, role.index)),
      idRuleEdited: false,
    });
  };

  /** A new resource type: the index follows it until typed by hand; a profile of another type goes. */
  const chooseType = (resourceType: string) => {
    if (form === undefined) return;
    const profileType = form.profile === "" ? undefined : defs?.entry(form.profile)?.type;
    setForm({
      ...form,
      resourceType,
      ...(profileType !== undefined && profileType !== resourceType.trim() ? { profile: "" } : {}),
      ...(form.indexTouched
        ? {}
        : { index: nextIndex(project, resourceType.trim(), form.role?.id) }),
      // A new role's context follows its type until chosen by hand (C3).
      ...(form.contextTouched
        ? {}
        : {
            behaviour: {
              ...form.behaviour,
              patient: proposedContext(project, resourceType.trim()).patientInstanceId ?? "",
              encounter: proposedContext(project, resourceType.trim()).encounterInstanceId ?? "",
            },
          }),
    });
  };

  /** The id rule shown: the default one while it follows the role, else the one edited. */
  const shownIdRule = (form: Form): IdRuleForm =>
    form.idRuleFollows
      ? idRuleFormOf(
          defaultIdRule(
            project,
            form.sourceId,
            form.resourceType.trim(),
            form.index === "" ? 0 : form.index,
          ),
        )
      : form.idRule;

  /** The id rule saved: the default one while it follows the role, the edited one, or the role's own. */
  const savedIdRule = (form: Form) =>
    form.idRuleFollows
      ? defaultIdRule(
          project,
          form.sourceId,
          form.resourceType.trim(),
          form.index === "" ? 0 : form.index,
        )
      : form.idRuleEdited
        ? idRuleOf(form.idRule)
        : form.role?.idRule;

  /** The role the form describes, as it would be saved (`id`: the role's, or the one given). */
  const formRole = (form: Form, id: string): Instance => {
    const label = form.label.trim();
    const description = form.description.trim();
    const profile = form.profile.trim();
    const { behaviour } = form;
    const idRule = savedIdRule(form);
    const context = {
      ...(behaviour.patient === "" ? {} : { patientInstanceId: behaviour.patient }),
      ...(behaviour.encounter === "" ? {} : { encounterInstanceId: behaviour.encounter }),
    };
    // A condition beyond the guide is kept as it is.
    const createWhen =
      behaviour.guided === undefined ? form.role?.createWhen : conditionOfGuided(behaviour.guided);
    const role: Instance = {
      ...form.role,
      id,
      resourceType: form.resourceType.trim(),
      index: form.index === "" ? 0 : form.index,
      sourceId: form.sourceId,
      ...(label === "" ? {} : { label }),
      ...(description === "" ? {} : { description }),
      ...(profile === "" ? {} : { profile }),
      multiplicity: multiplicityOf(behaviour.multiplicity),
      ...(Object.keys(context).length === 0 ? {} : { context }),
      ...(createWhen === undefined ? {} : { createWhen }),
      ...(form.fixed.length === 0 ? {} : { fixedValues: fixedValuesOf(form.fixed) }),
      ...(idRule === undefined ? {} : { idRule }),
    };
    // An emptied field, a dropped context and a dropped id rule are removed, not kept from before.
    if (label === "") delete role.label;
    if (description === "") delete role.description;
    if (profile === "") delete role.profile;
    if (Object.keys(context).length === 0) delete role.context;
    if (createWhen === undefined) delete role.createWhen;
    if (form.fixed.length === 0) delete role.fixedValues;
    if (idRule === undefined) delete role.idRule;
    return role;
  };

  const save = async (form: Form) => {
    if (form.index === "") {
      setForm({ ...form, error: t("roles.indexRequired") });
      return;
    }
    const current = { ...form, index: form.index };
    const resourceType = current.resourceType.trim();
    const profile = current.profile.trim();
    const issue = roleTypeIssue(defs, resourceType, profile);
    if (issue !== undefined) {
      setForm({ ...form, error: t(`roles.issues.${issue}`, { type: resourceType }) });
      return;
    }
    const table = project.sources.find((s) => s.id === current.sourceId);
    const { behaviour } = current;
    if (
      multiplicityIssue(behaviour.multiplicity, table) !== undefined ||
      (behaviour.guided?.rules ?? []).some((r) => ruleIssue(r, table) !== undefined) ||
      fixedIssues(current.fixed).some((i) => i !== undefined) ||
      (current.idRuleEdited && idRuleIssues(current.idRule, table).length > 0)
    ) {
      setForm({ ...form, error: t("roles.behaviour.fixFirst") });
      return;
    }
    const before = current.role;
    const saved = formRole(current, before?.id ?? store.newId("instance"));
    const version =
      before === undefined ? undefined : versions.get(objectKey("instance", before.id));
    const change: StoreChange =
      before === undefined
        ? { op: "create", kind: "instance", value: saved }
        : {
            op: "update",
            kind: "instance",
            id: saved.id,
            value: saved,
            ...(version === undefined ? {} : { readVersion: version }),
          };
    // The automatic references follow the context (F2); without definitions none is made.
    const found = await definitions?.();
    const contextElements =
      found === undefined || !("defs" in found)
        ? undefined
        : await loadContextElements(found, {
            resourceType,
            ...(profile === "" ? {} : { profile }),
          });
    const auto =
      contextElements === undefined
        ? { changes: [] }
        : autoReferences(
            project,
            before,
            saved,
            contextElements,
            () => store.newId("mapping"),
            versions,
          );
    const result = await store.apply([change, ...auto.changes]);
    if (result.ok) {
      onLoaded(result);
      setForm(undefined);
    } else setForm({ ...current, error: failure(result) });
  };

  const remove = async (role: Instance) => {
    const version = versions.get(objectKey("instance", role.id));
    const result = await store.apply([
      {
        op: "delete",
        kind: "instance",
        id: role.id,
        ...(version === undefined ? {} : { readVersion: version }),
      },
    ]);
    setDeleting(undefined);
    if (result.ok) onLoaded(result);
    else setNotice(failure(result));
  };

  const removeSlice = async (role: Instance, slice: Slice) => {
    const version = versions.get(objectKey("instance", role.id));
    const result = await store.apply([
      {
        op: "update",
        kind: "instance",
        id: role.id,
        value: withoutSlice(role, slice.id),
        ...(version === undefined ? {} : { readVersion: version }),
      },
    ]);
    setDeletingSlice(undefined);
    if (result.ok) onLoaded(result);
    else setNotice(failure(result));
  };

  return (
    <Stack gap="sm">
      <Group justify="space-between">
        <Text c="dimmed" size="sm">
          {t("roles.explanation")}
        </Text>
        <Group gap="xs">
          <TextInput
            aria-label={t("roles.filter")}
            placeholder={t("roles.filter")}
            value={filter}
            onChange={(e) => {
              setFilter(e.currentTarget.value);
            }}
          />
          <Button onClick={openNew}>{t("roles.add")}</Button>
        </Group>
      </Group>
      {notice !== undefined && (
        <Alert
          color="orange"
          withCloseButton
          onClose={() => {
            setNotice(undefined);
          }}
        >
          {notice}
        </Alert>
      )}
      {project.instances.length === 0 ? (
        <Text>{t("roles.none")}</Text>
      ) : (
        <Table striped aria-label={t("roles.title")}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t("roles.column.role")}</Table.Th>
              <Table.Th>{t("roles.column.type")}</Table.Th>
              <Table.Th>{t("roles.column.table")}</Table.Th>
              <Table.Th>{t("roles.column.multiplicity")}</Table.Th>
              <Table.Th>{t("roles.column.createWhen")}</Table.Th>
              <Table.Th>{t("roles.column.idRule")}</Table.Th>
              <Table.Th>{t("roles.column.slices")}</Table.Th>
              <Table.Th>{t("roles.column.rows")}</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {shown.map((role) => (
              <Table.Tr key={role.id}>
                <Table.Td>
                  <Text span size="sm" ff="monospace" c={ROLE_COLOR}>
                    {roleName(role)}
                  </Text>
                  {role.description !== undefined && (
                    <Text size="xs" c="dimmed" lineClamp={2}>
                      {role.description}
                    </Text>
                  )}
                </Table.Td>
                <Table.Td>
                  {role.resourceType}
                  {role.profile !== undefined && (
                    <Text size="xs" c="dimmed" title={role.profile}>
                      {defs?.entry(role.profile)?.name ?? role.profile}
                    </Text>
                  )}
                </Table.Td>
                <Table.Td>{sources.get(role.sourceId) ?? t("roles.tableMissing")}</Table.Td>
                <Table.Td>
                  {t(`roles.multiplicity.${multiplicityText(project, role).kind}`, {
                    ...multiplicityText(project, role),
                  })}
                </Table.Td>
                <Table.Td style={{ fontFamily: "var(--mantine-font-family-monospace)" }}>
                  {createWhenText(project, role) ?? (
                    <Text span size="sm" c="dimmed">
                      {t("roles.always")}
                    </Text>
                  )}
                </Table.Td>
                <Table.Td style={{ fontFamily: "var(--mantine-font-family-monospace)" }}>
                  {describeIdRule(project, role.idRule) ?? t("roles.noIdRule")}
                </Table.Td>
                <Table.Td>
                  {(role.slices ?? []).length === 0 ? (
                    <Text size="sm" c="dimmed">
                      {t("roles.noSlices")}
                    </Text>
                  ) : (
                    <Group gap={4}>
                      {(role.slices ?? []).map((slice) => (
                        <Badge
                          key={slice.id}
                          variant="light"
                          tt="none"
                          title={describeDiscriminator(slice)}
                          rightSection={
                            <CloseButton
                              size="xs"
                              aria-label={t("roles.deleteSlice", {
                                slice: slicePath(slice),
                                role: roleName(role),
                              })}
                              onClick={() => {
                                setDeletingSlice({ role, slice });
                              }}
                            />
                          }
                        >
                          {slicePath(slice)}
                        </Badge>
                      ))}
                    </Group>
                  )}
                </Table.Td>
                <Table.Td>{rowsUsing(project, role.id)}</Table.Td>
                <Table.Td>
                  <Group gap="xs" justify="flex-end">
                    <Button
                      size="xs"
                      variant="light"
                      aria-label={t("roles.editRole", { role: roleName(role) })}
                      onClick={() => {
                        openEdit(role);
                      }}
                    >
                      {t("roles.edit")}
                    </Button>
                    <Button
                      size="xs"
                      variant="light"
                      color="red"
                      aria-label={t("roles.deleteRole", { role: roleName(role) })}
                      onClick={() => {
                        setDeleting(role);
                      }}
                    >
                      {t("roles.delete")}
                    </Button>
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      <ReferenceGraph project={project} onOpen={openEdit} />

      <Modal
        opened={form !== undefined}
        size="lg"
        onClose={() => {
          setForm(undefined);
        }}
        title={
          form?.role === undefined
            ? t("roles.add")
            : t("roles.editTitle", { role: roleName(form.role) })
        }
      >
        {form !== undefined && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void save(form);
            }}
          >
            <Stack gap="sm">
              {defs === undefined ? (
                <TextInput
                  label={t("roles.field.resourceType")}
                  description={t("roles.field.resourceTypeHint")}
                  required
                  data-autofocus
                  value={form.resourceType}
                  onChange={(event) => {
                    chooseType(event.currentTarget.value);
                  }}
                />
              ) : (
                <Select
                  label={t("roles.field.resourceType")}
                  description={t("roles.field.resourceTypeList", { version: defs.fhirVersion })}
                  withAsterisk
                  searchable
                  data-autofocus
                  data={resourceTypes(defs)}
                  value={form.resourceType === "" ? null : form.resourceType}
                  onChange={(value) => {
                    chooseType(value ?? "");
                  }}
                  nothingFoundMessage={t("roles.field.noType")}
                  comboboxProps={{ withinPortal: false, hideDetached: false }}
                />
              )}
              <NumberInput
                label={t("roles.field.index")}
                min={0}
                allowDecimal={false}
                value={form.index}
                onChange={(value) => {
                  setForm({
                    ...form,
                    index: typeof value === "number" ? value : "",
                    indexTouched: true,
                  });
                }}
              />
              <TextInput
                label={t("roles.field.label")}
                value={form.label}
                onChange={(event) => {
                  setForm({ ...form, label: event.currentTarget.value });
                }}
              />
              {defs === undefined ? (
                <TextInput
                  label={t("roles.field.profile")}
                  description={t("roles.field.profileHint")}
                  value={form.profile}
                  onChange={(event) => {
                    setForm({ ...form, profile: event.currentTarget.value });
                  }}
                />
              ) : (
                <Select
                  label={t("roles.field.profile")}
                  description={t("roles.field.profileListHint")}
                  clearable
                  searchable
                  placeholder={t("roles.field.baseResource")}
                  data={[
                    ...profilesFor(defs, form.resourceType).map((p) => ({
                      value: p.url,
                      label: `${p.name} (${p.package})`,
                    })),
                    // A profile kept from before that the definitions do not have.
                    ...(form.profile !== "" &&
                    !profilesFor(defs, form.resourceType).some((p) => p.url === form.profile)
                      ? [{ value: form.profile, label: form.profile }]
                      : []),
                  ]}
                  value={form.profile === "" ? null : form.profile}
                  onChange={(value) => {
                    setForm({ ...form, profile: value ?? "" });
                  }}
                  comboboxProps={{ withinPortal: false, hideDetached: false }}
                />
              )}
              <Textarea
                label={t("roles.field.description")}
                rows={2}
                value={form.description}
                onChange={(event) => {
                  setForm({ ...form, description: event.currentTarget.value });
                }}
              />
              <NativeSelect
                label={t("roles.field.table")}
                value={form.sourceId}
                data={project.sources.map((s) => ({ value: s.id, label: s.name }))}
                onChange={(event) => {
                  setForm({ ...form, sourceId: event.currentTarget.value });
                }}
              />
              <RoleBehaviour
                project={project}
                roleId={form.role?.id}
                source={project.sources.find((s) => s.id === form.sourceId)}
                value={form.behaviour}
                {...(form.role === undefined
                  ? {}
                  : { keptCondition: createWhenText(project, form.role) ?? "" })}
                onChange={(behaviour) => {
                  setForm({
                    ...form,
                    behaviour,
                    contextTouched:
                      form.contextTouched ||
                      behaviour.patient !== form.behaviour.patient ||
                      behaviour.encounter !== form.behaviour.encounter,
                  });
                }}
              />
              <RoleValuesIds
                project={project}
                role={{
                  id: form.role?.id ?? "ins_new",
                  resourceType:
                    form.resourceType.trim() === "" ? "Basic" : form.resourceType.trim(),
                  index: form.index === "" ? 0 : form.index,
                  sourceId: form.sourceId,
                  multiplicity: { kind: "perRow" },
                  ...(form.role?.slices === undefined ? {} : { slices: form.role.slices }),
                }}
                source={project.sources.find((s) => s.id === form.sourceId)}
                fixed={form.fixed}
                idRule={shownIdRule(form)}
                {...(definitions === undefined ? {} : { definitions })}
                onFixed={(fixed) => {
                  setForm({ ...form, fixed });
                }}
                onIdRule={(idRule) => {
                  setForm({ ...form, idRule, idRuleFollows: false, idRuleEdited: true });
                }}
              />
              <AutoReferencesPreview
                project={project}
                role={formRole(form, form.role?.id ?? "ins_new")}
                elements={formElements}
              />
              {form.idRuleFollows && (
                <Text size="xs" c="dimmed">
                  {defaultIdRule(
                    project,
                    form.sourceId,
                    form.resourceType.trim(),
                    form.index === "" ? 0 : form.index,
                  ) === undefined
                    ? t("roles.noRowKey")
                    : t("roles.idRuleKept")}
                </Text>
              )}
              {form.error !== undefined && <Alert color="red">{form.error}</Alert>}
              <Group justify="flex-end">
                <Button
                  variant="default"
                  onClick={() => {
                    setForm(undefined);
                  }}
                >
                  {t("roles.cancel")}
                </Button>
                <Button type="submit">{t("roles.save")}</Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>

      <Modal
        opened={deleting !== undefined}
        onClose={() => {
          setDeleting(undefined);
        }}
        title={deleting === undefined ? "" : t("roles.deleteTitle", { role: roleName(deleting) })}
      >
        {deleting !== undefined && (
          <Stack gap="sm">
            <Text>{t("roles.deleteWarning", { count: rowsUsing(project, deleting.id) })}</Text>
            <Group justify="flex-end">
              <Button
                variant="default"
                onClick={() => {
                  setDeleting(undefined);
                }}
              >
                {t("roles.cancel")}
              </Button>
              <Button
                color="red"
                onClick={() => {
                  void remove(deleting);
                }}
              >
                {t("roles.delete")}
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
      <Modal
        opened={deletingSlice !== undefined}
        onClose={() => {
          setDeletingSlice(undefined);
        }}
        title={
          deletingSlice === undefined
            ? ""
            : t("roles.deleteSliceTitle", {
                slice: slicePath(deletingSlice.slice),
                role: roleName(deletingSlice.role),
              })
        }
      >
        {deletingSlice !== undefined && (
          <Stack gap="sm">
            <Text>
              {t("roles.deleteSliceWarning", {
                count: rowsUsingSlice(project, deletingSlice.role.id, deletingSlice.slice),
              })}
            </Text>
            <Group justify="flex-end">
              <Button
                variant="default"
                onClick={() => {
                  setDeletingSlice(undefined);
                }}
              >
                {t("roles.cancel")}
              </Button>
              <Button
                color="red"
                onClick={() => {
                  void removeSlice(deletingSlice.role, deletingSlice.slice);
                }}
              >
                {t("roles.delete")}
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}
