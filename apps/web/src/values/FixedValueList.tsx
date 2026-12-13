/**
 * A list of elements, each with a typed value (`{ path, value }`): a role's fixed values (C5) and
 * the elements a value of a value map sets (E6). The element is typed, or chosen in the path
 * picker when the caller offers it; the value is typed like a constant's. Texts come from the
 * caller's i18n section (`prefix`), which has the same keys as `roles.fixed`.
 */
import {
  ActionIcon,
  Badge,
  Button,
  Group,
  NativeSelect,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useTranslation } from "react-i18next";
import { type FixedDraft, NEW_FIXED } from "../roles/role-values-ids";
import { CONSTANT_TYPES } from "../transforms/transform-form";
import { ValueFields } from "./ValueFields";
import { EMPTY_VALUE, errorKey, kindOfType } from "./fhir-value";

/** An edited draft: it no longer stands for the value as read. */
export function withoutOriginal(draft: FixedDraft): FixedDraft {
  const copy = { ...draft };
  delete copy.original;
  return copy;
}

export interface FixedValueListProps {
  readonly fixed: readonly FixedDraft[];
  /** The first issue of each item, by position, as an i18n key under `<prefix>.issues`. */
  readonly issues: readonly (string | undefined)[];
  readonly prefix: string;
  readonly onFixed: (fixed: FixedDraft[]) => void;
  /** Opens the path picker for an item; without it the element is only typed. */
  readonly onChoosePath?: (i: number) => void;
}

export function FixedValueList({
  fixed,
  issues,
  prefix,
  onFixed,
  onChoosePath,
}: FixedValueListProps) {
  const { t } = useTranslation();
  /** An edit: the draft no longer stands for the value as read. */
  const setOne = (i: number, change: Partial<FixedDraft>) => {
    onFixed(
      fixed.map((f, k) => {
        if (k !== i) return f;
        const next: FixedDraft = { ...f, ...change };
        return next.original === undefined ? next : withoutOriginal(next);
      }),
    );
  };

  return (
    <Stack gap="xs">
      {fixed.length === 0 && (
        <Text size="sm" c="dimmed">
          {t(`${prefix}.none`)}
        </Text>
      )}
      {fixed.map((draft, i) => {
        const n = String(i + 1);
        const kind = kindOfType(draft.valueType);
        const issue = issues[i];
        return (
          <Stack
            key={i}
            gap={4}
            role="group"
            aria-label={t(`${prefix}.one`, { n })}
            p="xs"
            style={{ border: "1px solid var(--mantine-color-default-border)", borderRadius: 6 }}
          >
            <Group gap="xs" align="flex-end" wrap="nowrap">
              <TextInput
                label={t(`${prefix}.path`)}
                placeholder="status"
                ff="monospace"
                style={{ flex: 1 }}
                value={draft.path}
                onChange={(e) => {
                  setOne(i, { path: e.currentTarget.value });
                }}
              />
              {onChoosePath !== undefined && (
                <Button
                  variant="light"
                  size="sm"
                  aria-label={t(`${prefix}.choosePath`, { n })}
                  onClick={() => {
                    onChoosePath(i);
                  }}
                >
                  {t(`${prefix}.choose`)}
                </Button>
              )}
              {draft.kept === undefined && (
                <NativeSelect
                  label={t(`${prefix}.type`)}
                  value={draft.valueType}
                  data={CONSTANT_TYPES}
                  onChange={(e) => {
                    setOne(i, { valueType: e.currentTarget.value, value: EMPTY_VALUE });
                  }}
                />
              )}
              <ActionIcon
                variant="subtle"
                color="red"
                aria-label={t(`${prefix}.remove`, { n })}
                onClick={() => {
                  onFixed(fixed.filter((_, k) => k !== i));
                }}
              >
                ×
              </ActionIcon>
            </Group>
            {draft.kept !== undefined ? (
              <Text size="sm" c="dimmed">
                {t(`${prefix}.kept`)}
              </Text>
            ) : (
              kind !== undefined && (
                <ValueFields
                  kind={kind}
                  value={draft.value}
                  onChange={(value) => {
                    setOne(i, { value });
                  }}
                />
              )
            )}
            {kind?.kind === "coding" && (
              <Group>
                <Badge color="gray" variant="light">
                  {t(`${prefix}.notChecked`)}
                </Badge>
              </Group>
            )}
            {issue !== undefined && (
              <Text size="sm" c="red">
                {t(errorKey(issue, `${prefix}.issues`))}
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
            onFixed([...fixed, NEW_FIXED]);
          }}
        >
          {t(`${prefix}.add`)}
        </Button>
      </Group>
    </Stack>
  );
}
