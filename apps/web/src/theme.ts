/**
 * The look of the workbench, close to the specification's mock-ups (docs/images/screen-*.png),
 * through Mantine's theme only (#239): a dark navy header, blue as the action colour, violet for
 * roles, coloured chips for review statuses and a monospace face for names and paths.
 */
import { type MantineColor, createTheme } from "@mantine/core";
import type { Status } from "@cindermed/model";

export const theme = createTheme({
  primaryColor: "blue",
  defaultRadius: "md",
  fontFamily:
    'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  fontFamilyMonospace:
    'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, "Liberation Mono", monospace',
  headings: { fontWeight: "600" },
  components: {
    Badge: { defaultProps: { tt: "none", radius: "xl", fw: 500 } },
    Tabs: { defaultProps: { color: "blue" } },
  },
});

/** The header bar of the signed-in app (screens 1–3). */
export const HEADER_BACKGROUND = "#17203a";

/** The colour of a review status chip, as in screen 3. */
export const STATUS_COLORS: Readonly<Record<Status, MantineColor>> = {
  todo: "gray",
  draft: "gray",
  toReview: "orange",
  approved: "green",
  notMappable: "grape",
  excluded: "gray",
};

/** Roles are shown as violet links in the grid (screen 3). */
export const ROLE_COLOR = "var(--mantine-color-violet-7)";
