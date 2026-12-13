/**
 * The code search of the value map editor (E2, signed-in app only): a text or a code, searched in
 * a system the server serves (for now LOINC, through BioPortal or the LOINC FHIR server), and one
 * click to assign a result to the selected entry. The search runs on the server, which holds the
 * keys; codes of other systems (SNOMED CT…) are typed by hand.
 */
import { Button, Group, NativeSelect, ScrollArea, Stack, Text, TextInput } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { FoundCode } from "../api/client";

/** What the editor needs to search: the systems, and the search itself. */
export interface CodeSearch {
  readonly systems: readonly string[];
  readonly search: (text: string, system: string) => Promise<readonly FoundCode[]>;
}

export interface CodeSearchPanelProps {
  readonly codeSearch: CodeSearch;
  /** The number of the selected entry (from 1), which a result is assigned to. */
  readonly entry: number | undefined;
  readonly onAssign: (code: FoundCode) => void;
}

export function CodeSearchPanel({ codeSearch, entry, onAssign }: CodeSearchPanelProps) {
  const { t } = useTranslation();
  const [system, setSystem] = useState(codeSearch.systems[0] ?? "");
  const [text, setText] = useState("");
  const [results, setResults] = useState<readonly FoundCode[]>();
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string>();

  const run = async () => {
    if (text.trim().length < 2) {
      setError(t("valueMaps.search.tooShort"));
      return;
    }
    setSearching(true);
    setError(undefined);
    try {
      setResults(await codeSearch.search(text.trim(), system));
    } catch {
      // The server says why (no service, providers down); the panel says it in the user's words.
      setResults(undefined);
      setError(t("valueMaps.search.failed"));
    } finally {
      setSearching(false);
    }
  };

  return (
    <Stack
      gap="xs"
      role="search"
      aria-label={t("valueMaps.search.title")}
      style={{ width: 320, flexShrink: 0 }}
    >
      <Text size="sm" fw={500}>
        {t("valueMaps.search.title")}
      </Text>
      {codeSearch.systems.length > 1 && (
        <NativeSelect
          size="xs"
          label={t("valueMaps.search.system")}
          value={system}
          data={[...codeSearch.systems]}
          onChange={(e) => {
            setSystem(e.currentTarget.value);
          }}
        />
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <Group gap="xs" wrap="nowrap" align="flex-end">
          <TextInput
            size="xs"
            style={{ flex: 1 }}
            label={t("valueMaps.search.text", { system })}
            value={text}
            onChange={(e) => {
              setText(e.currentTarget.value);
            }}
          />
          <Button size="xs" type="submit" loading={searching}>
            {t("valueMaps.search.run")}
          </Button>
        </Group>
      </form>
      <Text size="xs" c="dimmed">
        {entry === undefined
          ? t("valueMaps.search.chooseEntry")
          : t("valueMaps.search.assignsTo", { n: entry })}
      </Text>
      {error !== undefined && (
        <Text size="xs" c="red" role="alert">
          {error}
        </Text>
      )}
      {results?.length === 0 && (
        <Text size="xs" c="dimmed">
          {t("valueMaps.search.none")}
        </Text>
      )}
      {results !== undefined && results.length > 0 && (
        <ScrollArea.Autosize mah={300}>
          <Stack gap={4} role="list" aria-label={t("valueMaps.search.results")}>
            {results.map((found) => (
              <Group
                key={`${found.system}|${found.code}`}
                role="listitem"
                gap="xs"
                wrap="nowrap"
                justify="space-between"
              >
                <Stack gap={0} style={{ minWidth: 0 }}>
                  <Text size="xs" ff="monospace">
                    {found.code}
                  </Text>
                  <Text size="xs" truncate>
                    {found.display ?? ""}
                  </Text>
                </Stack>
                <Button
                  size="compact-xs"
                  variant="light"
                  disabled={entry === undefined}
                  aria-label={t("valueMaps.search.assign", {
                    code: found.code,
                    n: entry ?? 0,
                  })}
                  onClick={() => {
                    onAssign(found);
                  }}
                >
                  {t("valueMaps.search.assignShort")}
                </Button>
              </Group>
            ))}
          </Stack>
        </ScrollArea.Autosize>
      )}
    </Stack>
  );
}
