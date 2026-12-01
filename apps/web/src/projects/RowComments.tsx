/**
 * The comments of one mapping row, in its detail panel (screen 3, #239): the threads on the row
 * and a form to add one. Replies, resolving and deleting stay in the Comments tab (A6, #233),
 * with its filters.
 */
import { Alert, Badge, Button, Group, Paper, Stack, Text, Textarea } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiComment, NewComment } from "../api/client";

export interface RowCommentsProps {
  readonly mappingId: string;
  /** Every comment of the project, as loaded last. */
  readonly comments: readonly ApiComment[];
  readonly onAdd: (comment: NewComment) => Promise<void>;
}

export function RowComments({ mappingId, comments, onAdd }: RowCommentsProps) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const mine = comments.filter((c) => c.target.kind === "mapping" && c.target.id === mappingId);
  const threads = mine.filter((c) => c.replyTo === undefined);

  const add = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      await onAdd({ target: { kind: "mapping", id: mappingId }, text: text.trim() });
      setText("");
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const one = (c: ApiComment, reply: boolean) => (
    <Paper key={c.id} withBorder p="xs" ml={reply ? "md" : 0}>
      <Group gap={6} mb={2}>
        <Text size="sm" fw={600}>
          {c.author}
        </Text>
        <Text size="xs" c="dimmed">
          {new Date(c.createdAt).toLocaleString()}
        </Text>
        {c.resolved === true && (
          <Badge size="xs" color="gray" variant="light">
            {t("comments.resolved")}
          </Badge>
        )}
      </Group>
      <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
        {c.text}
      </Text>
    </Paper>
  );

  return (
    <Stack gap="xs" aria-label={t("rowDetail.comments", { count: mine.length })}>
      <Text size="xs" fw={600} c="dimmed" tt="uppercase">
        {t("rowDetail.comments", { count: mine.length })}
      </Text>
      {threads.map((thread) => (
        <Stack key={thread.id} gap={4}>
          {one(thread, false)}
          {mine.filter((c) => c.replyTo === thread.id).map((c) => one(c, true))}
        </Stack>
      ))}
      <Textarea
        aria-label={t("rowDetail.newComment")}
        placeholder={t("rowDetail.newComment")}
        rows={2}
        value={text}
        onChange={(e) => {
          setText(e.currentTarget.value);
        }}
      />
      {failure !== undefined && <Alert color="red" title={failure} />}
      <Group justify="flex-end">
        <Button size="xs" loading={busy} disabled={text.trim() === ""} onClick={() => void add()}>
          {t("rowDetail.comment")}
        </Button>
      </Group>
    </Stack>
  );
}
