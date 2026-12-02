/**
 * The behaviour section of the role editor (C2–C4): multiplicity, context and creation condition.
 * Values a categorical column allows are offered as choices; other columns take typed values.
 */
import {
  ActionIcon,
  Alert,
  Button,
  Checkbox,
  Group,
  NativeSelect,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import type { ProjectFile, Source } from "@cindermed/model";
import { useTranslation } from "react-i18next";
import { roleName } from "../grid/rows";
import {
  type Guided,
  type MultiplicityForm,
  RULE_OPS,
  type Rule,
  type RuleOp,
  chosenGroup,
  contextChoices,
  multiplicityIssue,
  ruleIssue,
  takesValues,
} from "./role-behaviour";

export interface Behaviour {
  readonly multiplicity: MultiplicityForm;
  readonly patient: string;
  readonly encounter: string;
  /** The guided condition, or undefined when the role's condition is beyond the guide. */
  readonly guided: Guided | undefined;
}

export interface RoleBehaviourProps {
  readonly project: ProjectFile;
  readonly roleId: string | undefined;
  readonly source: Source | undefined;
  readonly value: Behaviour;
  /** The kept condition in words, when the guide cannot show it. */
  readonly keptCondition?: string;
  readonly onChange: (next: Behaviour) => void;
}

export function RoleBehaviour({
  project,
  roleId,
  source,
  value,
  keptCondition,
  onChange,
}: RoleBehaviourProps) {
  const { t } = useTranslation();
  const columns = source?.columns ?? [];
  const { patients, encounters } = contextChoices(project, roleId);
  const m = value.multiplicity;
  const mIssue = multiplicityIssue(m, source);
  const set = (change: Partial<Behaviour>) => {
    onChange({ ...value, ...change });
  };
  const setRule = (i: number, change: Partial<Rule>) => {
    if (value.guided === undefined) return;
    set({
      guided: {
        ...value.guided,
        rules: value.guided.rules.map((r, k) => (k === i ? { ...r, ...change } : r)),
      },
    });
  };

  return (
    <Stack gap="sm">
      <Stack gap={4}>
        <Text size="sm" fw={500}>
          {t("roles.behaviour.multiplicity")}
        </Text>
        {m.kind === "perValue" ? (
          <Text size="sm" c="dimmed">
            {t("roles.behaviour.perValueKept")}
          </Text>
        ) : (
          <SegmentedControl
            aria-label={t("roles.behaviour.multiplicity")}
            value={m.kind}
            data={[
              { value: "perRow", label: t("roles.behaviour.perRow") },
              { value: "perGroup", label: t("roles.behaviour.perGroup") },
            ]}
            onChange={(kind) => {
              set({
                multiplicity: {
                  kind: kind === "perGroup" ? "perGroup" : "perRow",
                  // A new group starts from the table's row key.
                  groupBy:
                    kind === "perGroup" && m.groupBy.length === 0
                      ? (source?.rowKey ?? [])
                      : m.groupBy,
                },
              });
            }}
          />
        )}
        {m.kind === "perGroup" && (
          <Stack gap={4} role="group" aria-label={t("roles.behaviour.groupBy")}>
            <Text size="xs" c="dimmed">
              {t("roles.behaviour.groupByHint")}
            </Text>
            <Group gap="md">
              {columns.map((c) => (
                <Checkbox
                  key={c.id}
                  label={c.name}
                  checked={m.groupBy.includes(c.id)}
                  onChange={(e) => {
                    const on = e.currentTarget.checked;
                    const checked = new Set(m.groupBy);
                    if (on) checked.add(c.id);
                    else checked.delete(c.id);
                    set({
                      multiplicity: { ...m, groupBy: chosenGroup(source, m.groupBy, checked) },
                    });
                  }}
                />
              ))}
            </Group>
          </Stack>
        )}
        {mIssue !== undefined && (
          <Text size="sm" c="red">
            {t(`roles.behaviour.issues.${mIssue}`)}
          </Text>
        )}
      </Stack>

      <Group grow>
        <NativeSelect
          label={t("roles.behaviour.patient")}
          description={t("roles.behaviour.contextHint")}
          value={value.patient}
          data={[
            { value: "", label: t("roles.behaviour.noContext") },
            ...patients.map((r) => ({ value: r.id, label: roleName(r) })),
          ]}
          onChange={(e) => {
            set({ patient: e.currentTarget.value });
          }}
        />
        <NativeSelect
          label={t("roles.behaviour.encounter")}
          description={t("roles.behaviour.contextHint")}
          value={value.encounter}
          data={[
            { value: "", label: t("roles.behaviour.noContext") },
            ...encounters.map((r) => ({ value: r.id, label: roleName(r) })),
          ]}
          onChange={(e) => {
            set({ encounter: e.currentTarget.value });
          }}
        />
      </Group>

      <Stack gap={4}>
        <Text size="sm" fw={500}>
          {t("roles.behaviour.createWhen")}
        </Text>
        {value.guided === undefined ? (
          <Alert color="blue" title={t("roles.behaviour.beyondGuide")}>
            <Text size="sm" ff="monospace">
              {keptCondition}
            </Text>
            <Button
              mt="xs"
              size="xs"
              variant="light"
              onClick={() => {
                set({ guided: { combine: "all", rules: [] } });
              }}
            >
              {t("roles.behaviour.replaceGuided")}
            </Button>
          </Alert>
        ) : (
          <>
            {value.guided.rules.length === 0 && (
              <Text size="sm" c="dimmed">
                {t("roles.behaviour.alwaysCreated")}
              </Text>
            )}
            {value.guided.rules.length > 1 && (
              <SegmentedControl
                aria-label={t("roles.behaviour.combine")}
                size="xs"
                value={value.guided.combine}
                data={[
                  { value: "all", label: t("roles.behaviour.all") },
                  { value: "any", label: t("roles.behaviour.any") },
                ]}
                onChange={(combine) => {
                  if (value.guided !== undefined)
                    set({
                      guided: { ...value.guided, combine: combine === "any" ? "any" : "all" },
                    });
                }}
              />
            )}
            {value.guided.rules.map((rule, i) => {
              const column = columns.find((c) => c.id === rule.columnId);
              const allowed = column?.allowedValues?.map((a) => a.code) ?? [];
              const needs = takesValues(rule.op);
              const issue = ruleIssue(rule, source);
              const n = String(i + 1);
              return (
                <Stack key={i} gap={4} role="group" aria-label={t("roles.behaviour.rule", { n })}>
                  <Group gap="xs" align="flex-end" wrap="nowrap">
                    <NativeSelect
                      aria-label={t("roles.behaviour.ruleColumn", { n })}
                      value={rule.columnId}
                      data={[
                        { value: "", label: t("roles.behaviour.chooseColumn") },
                        ...columns.map((c) => ({ value: c.id, label: c.name })),
                        ...(rule.columnId !== "" && column === undefined
                          ? [{ value: rule.columnId, label: t("roles.behaviour.otherTable") }]
                          : []),
                      ]}
                      onChange={(e) => {
                        setRule(i, { columnId: e.currentTarget.value, values: [] });
                      }}
                    />
                    <NativeSelect
                      aria-label={t("roles.behaviour.ruleOp", { n })}
                      value={rule.op}
                      data={RULE_OPS.map((op) => ({
                        value: op,
                        label: t(`roles.behaviour.ops.${op}`),
                      }))}
                      onChange={(e) => {
                        const op = e.currentTarget.value as RuleOp;
                        const keep = takesValues(op) === "none" ? [] : rule.values;
                        setRule(i, {
                          op,
                          values: takesValues(op) === "one" ? keep.slice(0, 1) : keep,
                        });
                      }}
                    />
                    {needs === "one" &&
                      (allowed.length > 0 ? (
                        <NativeSelect
                          aria-label={t("roles.behaviour.ruleValue", { n })}
                          value={rule.values[0] ?? ""}
                          data={[
                            { value: "", label: t("roles.behaviour.chooseValue") },
                            ...allowed.map((code) => ({ value: code, label: code })),
                          ]}
                          onChange={(e) => {
                            setRule(i, { values: [e.currentTarget.value] });
                          }}
                        />
                      ) : (
                        <TextInput
                          aria-label={t("roles.behaviour.ruleValue", { n })}
                          value={rule.values[0] ?? ""}
                          onChange={(e) => {
                            setRule(i, { values: [e.currentTarget.value] });
                          }}
                        />
                      ))}
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      aria-label={t("roles.behaviour.removeRule", { n })}
                      onClick={() => {
                        if (value.guided !== undefined)
                          set({
                            guided: {
                              ...value.guided,
                              rules: value.guided.rules.filter((_, k) => k !== i),
                            },
                          });
                      }}
                    >
                      ×
                    </ActionIcon>
                  </Group>
                  {needs === "many" &&
                    (allowed.length > 0 ? (
                      <Group
                        gap="md"
                        role="group"
                        aria-label={t("roles.behaviour.ruleValues", { n })}
                      >
                        {allowed.map((code) => (
                          <Checkbox
                            key={code}
                            label={code}
                            checked={rule.values.includes(code)}
                            onChange={(e) => {
                              const on = e.currentTarget.checked;
                              setRule(i, {
                                values: on
                                  ? allowed.filter((a) => a === code || rule.values.includes(a))
                                  : rule.values.filter((v) => v !== code),
                              });
                            }}
                          />
                        ))}
                      </Group>
                    ) : (
                      <Textarea
                        aria-label={t("roles.behaviour.ruleValues", { n })}
                        description={t("roles.behaviour.valuesHint")}
                        rows={2}
                        value={rule.values.join("\n")}
                        onChange={(e) => {
                          const text = e.currentTarget.value;
                          setRule(i, { values: text === "" ? [] : text.split("\n") });
                        }}
                      />
                    ))}
                  {issue !== undefined && (
                    <Text size="sm" c="red">
                      {t(`roles.behaviour.issues.${issue}`)}
                    </Text>
                  )}
                </Stack>
              );
            })}
            <Group>
              <Button
                size="xs"
                variant="light"
                onClick={() => {
                  if (value.guided !== undefined)
                    set({
                      guided: {
                        ...value.guided,
                        rules: [
                          ...value.guided.rules,
                          { columnId: "", op: "notEmpty", values: [] },
                        ],
                      },
                    });
                }}
              >
                {t("roles.behaviour.addRule")}
              </Button>
            </Group>
          </>
        )}
      </Stack>
    </Stack>
  );
}
