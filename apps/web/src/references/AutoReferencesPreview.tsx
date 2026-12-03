/**
 * The automatic references a role gets from its context (F2), shown in the role editor before
 * saving: the element, the target and the relation it goes through, or why none is made.
 */
import { Badge, Group, Stack, Text } from "@mantine/core";
import type { Instance, ProjectFile } from "@cindermed/model";
import { useTranslation } from "react-i18next";
import { roleName } from "../grid/rows";
import { type ContextElements, SLOTS, resolution, writes } from "./reference-logic";

export interface AutoReferencesPreviewProps {
  readonly project: ProjectFile;
  /** The role as it would be saved. */
  readonly role: Instance;
  /** The elements the context fills; `undefined` without FHIR definitions, `null` while loading. */
  readonly elements: ContextElements | undefined | null;
}

export function AutoReferencesPreview({ project, role, elements }: AutoReferencesPreviewProps) {
  const { t } = useTranslation();
  const chosen = SLOTS.flatMap((s) => {
    const target = project.instances.find((i) => i.id === role.context?.[s.key]);
    return target === undefined ? [] : [{ ...s, target }];
  });
  if (chosen.length === 0) return null;
  return (
    <Stack gap={4} role="group" aria-label={t("references.auto.title")}>
      <Text size="sm" fw={500}>
        {t("references.auto.title")}
      </Text>
      {elements === null && (
        <Text size="sm" c="dimmed">
          {t("references.auto.loading")}
        </Text>
      )}
      {elements === undefined && (
        <Text size="sm" c="dimmed">
          {t("references.auto.noDefinitions")}
        </Text>
      )}
      {elements !== undefined &&
        elements !== null &&
        chosen.map(({ slot, target }) => {
          const element = elements[slot];
          const written =
            element !== undefined &&
            project.mappings.some(
              (m) =>
                m.instanceId === role.id &&
                writes(m.path, element) &&
                !(m.transform.kind === "reference" && m.transform.auto === true),
            );
          const resolved = resolution(project, role, target);
          const relation = resolved.ok
            ? (project.sourceRelations ?? []).find((r) => r.id === resolved.via)
            : undefined;
          return (
            <Group key={slot} gap="xs" wrap="nowrap" data-testid={`auto-${slot}`}>
              <Badge variant="outline" color="gray" style={{ borderStyle: "dashed" }}>
                {t("references.auto.badge")}
              </Badge>
              <Text size="sm">
                {element === undefined
                  ? t("references.auto.noElement", {
                      type: role.resourceType,
                      slot: t(`references.slots.${slot}`),
                    })
                  : written
                    ? t("references.auto.written", { element })
                    : !resolved.ok
                      ? t(`references.auto.issues.${resolved.issue}`, {
                          element,
                          role: roleName(role),
                          target: roleName(target),
                        })
                      : relation === undefined
                        ? t("references.auto.made", { element, target: roleName(target) })
                        : t("references.auto.madeVia", {
                            element,
                            target: roleName(target),
                            from: project.sources.find((s) => s.id === relation.from.sourceId)
                              ?.name,
                            to: project.sources.find((s) => s.id === relation.to.sourceId)?.name,
                          })}
              </Text>
            </Group>
          );
        })}
    </Stack>
  );
}
