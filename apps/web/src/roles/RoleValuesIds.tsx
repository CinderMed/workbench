/**
 * The fixed values and id rule sections of the role editor (C5, C6). A fixed value's element is
 * typed or chosen in the path picker; its value is typed like a constant's. The id rule is built
 * from fixed text and the table's columns, with a preview that shows the shape of the ids, never
 * a data value.
 */
import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  NativeSelect,
  NumberInput,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import type { Instance, ProjectFile, Source } from "@cindermed/model";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PathPicker } from "../picker/PathPicker";
import type { BrowserDefinitions } from "../validation/index-fetch";
import { FixedValueList, withoutOriginal } from "../values/FixedValueList";
import {
  type FixedDraft,
  type IdRuleForm,
  fixedIssues,
  idPreview,
  idRuleIssues,
} from "./role-values-ids";

export interface RoleValuesIdsProps {
  readonly project: ProjectFile;
  /** The role as edited so far, for the path picker. */
  readonly role: Instance;
  readonly source: Source | undefined;
  readonly fixed: readonly FixedDraft[];
  readonly idRule: IdRuleForm;
  readonly definitions?: () => Promise<BrowserDefinitions>;
  readonly onFixed: (fixed: FixedDraft[]) => void;
  readonly onIdRule: (idRule: IdRuleForm) => void;
}

export function RoleValuesIds({
  project,
  role,
  source,
  fixed,
  idRule,
  definitions,
  onFixed,
  onIdRule,
}: RoleValuesIdsProps) {
  const { t } = useTranslation();
  const [picking, setPicking] = useState<number>();
  /** The path chosen in the picker: the draft no longer stands for the value as read. */
  const setPath = (i: number, path: string) => {
    onFixed(fixed.map((f, k) => (k === i ? withoutOriginal({ ...f, path }) : f)));
  };
  const columns = source?.columns ?? [];
  const name = (id: string) => columns.find((c) => c.id === id)?.name ?? t("roles.ids.otherTable");
  const set = (change: Partial<IdRuleForm>) => {
    onIdRule({ ...idRule, ...change });
  };
  const preview = idPreview(project, idRule);
  const ruleIssues = idRuleIssues(idRule, source);
  const move = (i: number, by: number) => {
    const next = [...idRule.columns];
    const [moved] = next.splice(i, 1);
    if (moved !== undefined) next.splice(i + by, 0, moved);
    set({ columns: next });
  };

  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Text size="sm" fw={500}>
          {t("roles.fixed.title")}
        </Text>
        <FixedValueList
          fixed={fixed}
          issues={fixedIssues(fixed)}
          prefix="roles.fixed"
          onFixed={onFixed}
          {...(definitions === undefined ? {} : { onChoosePath: setPicking })}
        />
      </Stack>

      <Stack gap="xs">
        <Checkbox
          label={t("roles.ids.enabled")}
          description={t("roles.ids.hint")}
          checked={idRule.enabled}
          onChange={(e) => {
            set({ enabled: e.currentTarget.checked });
          }}
        />
        {idRule.enabled && (
          <>
            <Stack gap={4} role="group" aria-label={t("roles.ids.literals")}>
              <Text size="sm">{t("roles.ids.literals")}</Text>
              {idRule.literals.map((literal, i) => (
                <Group key={i} gap="xs" wrap="nowrap">
                  <TextInput
                    aria-label={t("roles.ids.literal", { n: String(i + 1) })}
                    ff="monospace"
                    value={literal}
                    onChange={(e) => {
                      const text = e.currentTarget.value;
                      set({ literals: idRule.literals.map((l, k) => (k === i ? text : l)) });
                    }}
                  />
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    aria-label={t("roles.ids.removeLiteral", { n: String(i + 1) })}
                    onClick={() => {
                      set({ literals: idRule.literals.filter((_, k) => k !== i) });
                    }}
                  >
                    ×
                  </ActionIcon>
                </Group>
              ))}
              <Group>
                <Button
                  size="xs"
                  variant="subtle"
                  onClick={() => {
                    set({ literals: [...idRule.literals, ""] });
                  }}
                >
                  {t("roles.ids.addLiteral")}
                </Button>
              </Group>
            </Stack>
            <Stack gap={4} role="group" aria-label={t("roles.ids.columns")}>
              <Text size="sm">{t("roles.ids.columns")}</Text>
              {idRule.columns.map((id, i) => (
                <Group key={`${id}-${String(i)}`} gap="xs" wrap="nowrap">
                  <Text size="sm" ff="monospace" style={{ flex: 1 }}>
                    {name(id)}
                  </Text>
                  <ActionIcon
                    variant="subtle"
                    disabled={i === 0}
                    aria-label={t("roles.ids.up", { name: name(id) })}
                    onClick={() => {
                      move(i, -1);
                    }}
                  >
                    ↑
                  </ActionIcon>
                  <ActionIcon
                    variant="subtle"
                    disabled={i === idRule.columns.length - 1}
                    aria-label={t("roles.ids.down", { name: name(id) })}
                    onClick={() => {
                      move(i, 1);
                    }}
                  >
                    ↓
                  </ActionIcon>
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    aria-label={t("roles.ids.removeColumn", { name: name(id) })}
                    onClick={() => {
                      set({ columns: idRule.columns.filter((_, k) => k !== i) });
                    }}
                  >
                    ×
                  </ActionIcon>
                </Group>
              ))}
              <NativeSelect
                aria-label={t("roles.ids.addColumn")}
                value=""
                data={[
                  { value: "", label: t("roles.ids.addColumn") },
                  ...columns
                    .filter((c) => !idRule.columns.includes(c.id))
                    .map((c) => ({ value: c.id, label: c.name })),
                ]}
                onChange={(e) => {
                  const id = e.currentTarget.value;
                  if (id !== "") set({ columns: [...idRule.columns, id] });
                }}
              />
            </Stack>
            <Group gap="md" align="flex-end">
              <TextInput
                label={t("roles.ids.separator")}
                w={110}
                ff="monospace"
                value={idRule.separator}
                onChange={(e) => {
                  set({ separator: e.currentTarget.value });
                }}
              />
              <SegmentedControl
                aria-label={t("roles.ids.encoding")}
                value={idRule.encoding}
                data={[
                  { value: "hash", label: t("roles.ids.hash") },
                  { value: "sanitize", label: t("roles.ids.sanitize") },
                ]}
                onChange={(value) => {
                  set({ encoding: value === "sanitize" ? "sanitize" : "hash" });
                }}
              />
              {idRule.encoding === "hash" && (
                <NumberInput
                  label={t("roles.ids.hashLength")}
                  w={140}
                  min={16}
                  max={40}
                  allowDecimal={false}
                  value={idRule.hashLength}
                  onChange={(value) => {
                    set({ hashLength: typeof value === "number" ? value : "" });
                  }}
                />
              )}
            </Group>
            {preview !== undefined && (
              <Text size="sm" data-testid="id-preview">
                {t(preview.atLeast ? "roles.ids.previewAtLeast" : "roles.ids.preview", {
                  id: preview.text,
                  count: preview.length,
                })}
              </Text>
            )}
            {idRule.encoding === "sanitize" && (
              <Text size="xs" c="orange">
                {t("roles.ids.sanitizeWarning")}
              </Text>
            )}
            {ruleIssues.map((issue) => (
              <Text key={issue} size="sm" c="red">
                {t(`roles.ids.issues.${issue}`)}
              </Text>
            ))}
          </>
        )}
      </Stack>

      {picking !== undefined && definitions !== undefined && (
        <PathPicker
          role={role}
          {...(fixed[picking]?.path === undefined || fixed[picking].path === ""
            ? {}
            : { current: fixed[picking].path })}
          definitions={definitions}
          onClose={() => {
            setPicking(undefined);
          }}
          onPick={(path) => {
            setPath(picking, path);
            setPicking(undefined);
          }}
        />
      )}
    </Stack>
  );
}
