/**
 * Comments of a project (A6, #43, ADR-0029): the threads, filtered to the unresolved ones or to
 * those that mention me, with reply, resolve and delete; and a form to comment on a row (or one
 * of its cells), a role, a column or a value map (or one of its entries). Mentions are `@Name`
 * in the text; nothing is sent to anyone. The API enforces who may do what; a refusal is shown
 * with its reason.
 */
import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  NativeSelect,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  Textarea,
} from "@mantine/core";
import type { ProjectFile } from "@cindermed/model";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient, ApiComment, CommentKind } from "../api/client";

export interface CommentsPanelProps {
  readonly api: ApiClient;
  readonly projectId: string;
  readonly project: ProjectFile;
  /** After a comment changed the project (an object may have got a review): reload it. */
  readonly onChanged: () => void;
}

type Filter = "all" | "unresolved" | "mentions";

/** The cells of a row a comment can be about. */
const ROW_FIELDS = ["path", "transform", "condition", "repeat", "notes"] as const;

/** The objects that take comments, with the label shown for each. */
function targets(project: ProjectFile): { kind: CommentKind; id: string; label: string }[] {
  return [
    ...project.mappings.map((m) => ({ kind: "mapping" as const, id: m.id, label: m.code })),
    ...project.instances.map((i) => ({
      kind: "instance" as const,
      id: i.id,
      label: `${i.resourceType}[${String(i.index)}]${i.label === undefined ? "" : ` · ${i.label}`}`,
    })),
    ...project.sources.flatMap((s) =>
      s.columns.map((c) => ({ kind: "column" as const, id: c.id, label: `${s.name}.${c.name}` })),
    ),
    ...project.valueMaps.map((v) => ({ kind: "valueMap" as const, id: v.id, label: v.name })),
  ];
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function CommentsPanel({ api, projectId, project, onChanged }: CommentsPanelProps) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<Filter>("all");
  const [comments, setComments] = useState<ApiComment[] | undefined>();
  const [failure, setFailure] = useState<string>();
  const [replyTo, setReplyTo] = useState<ApiComment>();
  const all = useMemo(() => targets(project), [project]);
  const labelOf = (kind: string, id: string) =>
    all.find((x) => x.kind === kind && x.id === id)?.label ?? id;

  const [target, setTarget] = useState(() => {
    const first = all[0];
    return first === undefined ? "" : `${first.kind}/${first.id}`;
  });
  const [on, setOn] = useState("");
  const [text, setText] = useState("");

  const load = useCallback(
    () => api.comments(projectId, filter === "all" ? undefined : filter),
    [api, projectId, filter],
  );
  useEffect(() => {
    let current = true;
    load().then(
      (found) => {
        if (current) setComments(found);
      },
      (error: unknown) => {
        if (current) setFailure(message(error));
      },
    );
    return () => {
      current = false;
    };
  }, [load]);

  const act = async (run: () => Promise<unknown>) => {
    try {
      await run();
      setFailure(undefined);
      setComments(await load());
      onChanged();
    } catch (error) {
      setFailure(message(error));
    }
  };

  const [kind = "", id = ""] = target.split("/");
  const object = kind === "valueMap" ? project.valueMaps.find((v) => v.id === id) : undefined;
  const onChoices =
    kind === "mapping"
      ? ROW_FIELDS.map((f) => ({ value: `field:${f}`, label: t(`comments.fields.${f}`) }))
      : kind === "valueMap"
        ? (object?.entries ?? []).map((e) => ({
            value: `entry:${e.sourceValue}`,
            label: e.sourceValue,
          }))
        : [];

  const submit = () =>
    act(async () => {
      const [onKind, ...rest] = on.split(":");
      const value = rest.join(":");
      const about =
        on === "" ? {} : { on: onKind === "field" ? { field: value } : { entry: value } };
      await api.addComment(projectId, {
        target:
          replyTo === undefined
            ? { kind: kind as CommentKind, id }
            : { kind: replyTo.target.kind, id: replyTo.target.id },
        text,
        ...(replyTo === undefined ? about : { replyTo: replyTo.id }),
      });
      setText("");
      setReplyTo(undefined);
    });

  // Threads: first comments in order, each with its replies.
  const roots = (comments ?? []).filter((c) => c.replyTo === undefined);
  const repliesOf = (root: ApiComment) => (comments ?? []).filter((c) => c.replyTo === root.id);
  const orphans = (comments ?? []).filter(
    (c) => c.replyTo !== undefined && !roots.some((r) => r.id === c.replyTo),
  );

  const card = (c: ApiComment, reply: boolean) => (
    <Paper
      key={c.id}
      withBorder
      p="xs"
      ml={reply ? "lg" : 0}
      aria-label={t("comments.by", { author: c.author })}
    >
      <Group justify="space-between" gap="xs">
        <Group gap="xs">
          <Text size="sm" fw={500}>
            {c.author}
          </Text>
          <Text size="xs" c="dimmed">
            {new Date(c.createdAt).toLocaleString()}
          </Text>
          {c.resolved === true && (
            <Badge color="green" variant="light">
              {t("comments.resolved")}
            </Badge>
          )}
        </Group>
        <Group gap={4}>
          {!reply && (
            <Button
              size="xs"
              variant="subtle"
              onClick={() => {
                setReplyTo(c);
              }}
            >
              {t("comments.reply")}
            </Button>
          )}
          {!reply && (
            <Button
              size="xs"
              variant="subtle"
              onClick={() => void act(() => api.resolveComment(projectId, c, c.resolved !== true))}
            >
              {c.resolved === true ? t("comments.reopen") : t("comments.resolve")}
            </Button>
          )}
          <Button
            size="xs"
            variant="subtle"
            color="red"
            aria-label={t("comments.deleteOne", { author: c.author })}
            onClick={() => void act(() => api.deleteComment(projectId, c))}
          >
            {t("comments.delete")}
          </Button>
        </Group>
      </Group>
      <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
        {c.text}
      </Text>
    </Paper>
  );

  return (
    <Stack gap="sm">
      <SegmentedControl
        aria-label={t("comments.filter")}
        value={filter}
        onChange={(value) => {
          setFilter(value);
        }}
        data={[
          { value: "all", label: t("comments.all") },
          { value: "unresolved", label: t("comments.unresolved") },
          { value: "mentions", label: t("comments.mentions") },
        ]}
      />
      {failure !== undefined && (
        <Alert
          color="red"
          title={failure}
          withCloseButton
          onClose={() => {
            setFailure(undefined);
          }}
        />
      )}
      {comments === undefined && failure === undefined && <Loader size="sm" />}
      {comments?.length === 0 && <Text c="dimmed">{t("comments.none")}</Text>}
      {[...roots, ...orphans].map((root) => (
        <Stack key={root.id} gap={4}>
          <Text size="xs" c="dimmed">
            {t("comments.on", { object: labelOf(root.target.kind, root.target.id) })}
            {root.on !== undefined &&
              ("field" in root.on
                ? ` · ${t("comments.cell", { field: t(`comments.fields.${root.on.field}`, { defaultValue: root.on.field }) })}`
                : ` · ${t("comments.entry", { entry: root.on.entry })}`)}
          </Text>
          {card(root, false)}
          {repliesOf(root).map((r) => card(r, true))}
        </Stack>
      ))}

      <Paper withBorder p="sm">
        <Stack gap="xs">
          {replyTo === undefined ? (
            <Group grow align="flex-end">
              <NativeSelect
                label={t("comments.about")}
                value={target}
                data={all.map((x) => ({
                  value: `${x.kind}/${x.id}`,
                  label: `${t(`comments.kinds.${x.kind}`)} ${x.label}`,
                }))}
                onChange={(e) => {
                  setTarget(e.currentTarget.value);
                  setOn("");
                }}
              />
              {onChoices.length > 0 && (
                <NativeSelect
                  label={kind === "mapping" ? t("comments.aboutCell") : t("comments.aboutEntry")}
                  value={on}
                  data={[{ value: "", label: t("comments.whole") }, ...onChoices]}
                  onChange={(e) => {
                    setOn(e.currentTarget.value);
                  }}
                />
              )}
            </Group>
          ) : (
            <Group justify="space-between">
              <Text size="sm">{t("comments.replyingTo", { author: replyTo.author })}</Text>
              <Button
                size="xs"
                variant="subtle"
                onClick={() => {
                  setReplyTo(undefined);
                }}
              >
                {t("roles.cancel")}
              </Button>
            </Group>
          )}
          <Textarea
            label={t("comments.text")}
            description={t("comments.textHint")}
            rows={3}
            value={text}
            onChange={(e) => {
              setText(e.currentTarget.value);
            }}
          />
          <Group justify="flex-end">
            <Button
              disabled={text.trim() === "" || (replyTo === undefined && target === "")}
              onClick={() => void submit()}
            >
              {replyTo === undefined ? t("comments.add") : t("comments.reply")}
            </Button>
          </Group>
        </Stack>
      </Paper>
    </Stack>
  );
}
