/**
 * The comparison of a conflict (A3, #221): for each object someone else changed, its fields as
 * you would write them and as they are now, and the choice of which to keep.
 */
import { Button, Code, Group, Modal, Stack, Table, Text } from "@mantine/core";
import type { StoredKind } from "@cindermed/model";
import { useTranslation } from "react-i18next";
import { type Choice, type Conflict, objectOf } from "./resolving-store";

export interface ConflictDialogProps {
  readonly conflict: Conflict | undefined;
  readonly onChoose: (choice: Choice) => void;
}

const show = (value: unknown) => (value === undefined ? "—" : JSON.stringify(value));

/** The top-level fields that differ between two values, with both sides. */
function differences(
  mine: unknown,
  theirs: unknown,
): { field: string; mine: string; theirs: string }[] {
  const a = (mine ?? {}) as Record<string, unknown>;
  const b = (theirs ?? {}) as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((k) => k !== "id" && JSON.stringify(a[k]) !== JSON.stringify(b[k]))
    .sort()
    .map((field) => ({ field, mine: show(a[field]), theirs: show(b[field]) }));
}

export function ConflictDialog({ conflict, onChoose }: ConflictDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal
      opened={conflict !== undefined}
      onClose={() => {
        onChoose("theirs");
      }}
      title={t("conflict.title")}
      size="xl"
    >
      {conflict !== undefined && (
        <Stack gap="md">
          <Text size="sm">{t("conflict.explanation")}</Text>
          {conflict.keys.map((key) => {
            const [kind = "", id = ""] = key.split("/");
            const change = conflict.changes.find(
              (c) => c.kind === kind && (c.op === "create" ? c.value.id : c.id) === id,
            );
            const theirs = objectOf(conflict.current.project, kind as StoredKind, id);
            const mine = change === undefined || change.op === "delete" ? undefined : change.value;
            return (
              <Stack key={key} gap={4}>
                <Text fw={500}>{t("conflict.object", { kind, id })}</Text>
                {theirs === undefined ? (
                  <Text size="sm" c="red">
                    {t("conflict.deleted")}
                  </Text>
                ) : change?.op === "delete" ? (
                  <Text size="sm">{t("conflict.youDelete")}</Text>
                ) : (
                  <Table aria-label={t("conflict.object", { kind, id })}>
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>{t("conflict.field")}</Table.Th>
                        <Table.Th>{t("conflict.mine")}</Table.Th>
                        <Table.Th>{t("conflict.theirs")}</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {differences(mine, theirs).map((d) => (
                        <Table.Tr key={d.field}>
                          <Table.Td>{d.field}</Table.Td>
                          <Table.Td>
                            <Code>{d.mine}</Code>
                          </Table.Td>
                          <Table.Td>
                            <Code>{d.theirs}</Code>
                          </Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                )}
              </Stack>
            );
          })}
          <Group justify="flex-end">
            <Button
              variant="default"
              onClick={() => {
                onChoose("theirs");
              }}
            >
              {t("conflict.keepTheirs")}
            </Button>
            <Button
              onClick={() => {
                onChoose("mine");
              }}
            >
              {t("conflict.keepMine")}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
