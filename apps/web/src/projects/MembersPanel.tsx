/**
 * The members of a project (A2, #19): who has which role, the invitations waiting, and, for
 * owners, inviting by email, changing roles and removing members. Anyone may leave a project.
 * There is no mail server in the MVP: an invitation is accepted when someone signs in with that
 * verified email, so the owner tells them to sign in. The API enforces every rule; the panel only
 * hides what the caller's role cannot do.
 */
import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  NativeSelect,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient, Members, Role } from "../api/client";

const ROLES: readonly Role[] = ["owner", "mapper", "reviewer", "engineer", "viewer"];

export interface MembersPanelProps {
  readonly api: ApiClient;
  readonly project: { readonly id: string; readonly name: string; readonly role: Role };
  /** The caller's user id (from `GET /me`), to offer "Leave" on their own line. */
  readonly me: string;
  /** After the caller left the project. */
  readonly onLeft: () => void;
}

type Load =
  { kind: "loading" } | { kind: "ready"; members: Members } | { kind: "error"; message: string };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function MembersPanel({ api, project, me, onLeft }: MembersPanelProps) {
  const { t } = useTranslation();
  const owner = project.role === "owner";
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string }>();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("mapper");

  const refresh = useCallback(async () => {
    try {
      setLoad({ kind: "ready", members: await api.members(project.id) });
    } catch (error) {
      setLoad({ kind: "error", message: message(error) });
    }
  }, [api, project.id]);
  useEffect(() => {
    let current = true;
    api.members(project.id).then(
      (members) => {
        if (current) setLoad({ kind: "ready", members });
      },
      (error: unknown) => {
        if (current) setLoad({ kind: "error", message: message(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [api, project.id]);

  /** Runs a change, says how it went, and reloads the members. */
  const act = async (run: () => Promise<string | undefined>) => {
    try {
      const done = await run();
      setNotice(done === undefined ? undefined : { kind: "ok", text: done });
      await refresh();
    } catch (error) {
      setNotice({ kind: "error", text: message(error) });
    }
  };

  const invite = () =>
    act(async () => {
      const address = email.trim();
      const outcome = await api.invite(project.id, address, role);
      setEmail("");
      return outcome === "member"
        ? t("members.added", { email: address })
        : t("members.invited", { email: address });
    });

  return (
    <Stack gap="sm">
      <Title order={4}>{t("members.title", { name: project.name })}</Title>
      {notice !== undefined && (
        <Alert
          color={notice.kind === "ok" ? "green" : "red"}
          withCloseButton
          onClose={() => {
            setNotice(undefined);
          }}
          title={notice.text}
        />
      )}
      {load.kind === "loading" && (
        <Group gap="xs">
          <Loader size="sm" />
          <Text>{t("members.loading")}</Text>
        </Group>
      )}
      {load.kind === "error" && (
        <Alert color="red" title={t("members.loadFailed", { message: load.message })} />
      )}
      {load.kind === "ready" && (
        <>
          <Table aria-label={t("members.list")}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t("members.name")}</Table.Th>
                <Table.Th>{t("members.email")}</Table.Th>
                <Table.Th>{t("projects.role")}</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {load.members.members.map((m) => (
                <Table.Tr key={m.id}>
                  <Table.Td>{m.name}</Table.Td>
                  <Table.Td>{m.email}</Table.Td>
                  <Table.Td>
                    {owner ? (
                      <NativeSelect
                        aria-label={t("members.roleOf", { name: m.name })}
                        value={m.role}
                        data={ROLES.map((r) => ({ value: r, label: t(`projects.roles.${r}`) }))}
                        onChange={(e) => {
                          const next = e.currentTarget.value as Role;
                          void act(async () => {
                            await api.setRole(project.id, m.id, next);
                            return t("members.roleChanged", { name: m.name });
                          });
                        }}
                      />
                    ) : (
                      <Badge variant="light">{t(`projects.roles.${m.role}`)}</Badge>
                    )}
                  </Table.Td>
                  <Table.Td>
                    {m.id === me ? (
                      <Button
                        size="xs"
                        variant="subtle"
                        color="red"
                        onClick={() =>
                          void act(async () => {
                            await api.removeMember(project.id, m.id);
                            onLeft();
                            return undefined;
                          })
                        }
                      >
                        {t("members.leave")}
                      </Button>
                    ) : (
                      owner && (
                        <Button
                          size="xs"
                          variant="subtle"
                          color="red"
                          aria-label={t("members.removeOne", { name: m.name })}
                          onClick={() =>
                            void act(async () => {
                              await api.removeMember(project.id, m.id);
                              return t("members.removed", { name: m.name });
                            })
                          }
                        >
                          {t("members.remove")}
                        </Button>
                      )
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>

          {load.members.invitations.length > 0 && (
            <Stack gap={4}>
              <Text fw={500} size="sm">
                {t("members.waiting")}
              </Text>
              {load.members.invitations.map((i) => (
                <Group key={i.email} gap="xs">
                  <Text size="sm">{i.email}</Text>
                  <Badge variant="outline">{t(`projects.roles.${i.role}`)}</Badge>
                  {owner && (
                    <Button
                      size="xs"
                      variant="subtle"
                      aria-label={t("members.withdrawOne", { email: i.email })}
                      onClick={() =>
                        void act(async () => {
                          await api.withdrawInvitation(project.id, i.email);
                          return t("members.withdrawn", { email: i.email });
                        })
                      }
                    >
                      {t("members.withdraw")}
                    </Button>
                  )}
                </Group>
              ))}
            </Stack>
          )}

          {owner && (
            <Group align="flex-end" gap="xs">
              <TextInput
                label={t("members.inviteEmail")}
                description={t("members.inviteHint")}
                value={email}
                onChange={(e) => {
                  setEmail(e.currentTarget.value);
                }}
                style={{ flex: 1 }}
              />
              <NativeSelect
                label={t("projects.role")}
                value={role}
                data={ROLES.map((r) => ({ value: r, label: t(`projects.roles.${r}`) }))}
                onChange={(e) => {
                  setRole(e.currentTarget.value as Role);
                }}
              />
              <Button disabled={email.trim() === ""} onClick={() => void invite()}>
                {t("members.invite")}
              </Button>
            </Group>
          )}
        </>
      )}
    </Stack>
  );
}
