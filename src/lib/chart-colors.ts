/**
 * Data colours for inline `style` fills, as design tokens (globals.css) — the
 * one place charts get their colour from, so History and Activity can't drift
 * apart and no hex literal lives in a component.
 */

/** Heart-rate zones 1–5. */
export const ZONE_COLORS = [
  "var(--color-lichen)",
  "var(--color-brocco)",
  "var(--color-amber)",
  "var(--color-ember)",
  "var(--color-hot)",
] as const;

/** Session kinds in the sessions-per-week chart. */
export const KIND_COLORS: Record<"climb" | "strength" | "run" | "ride" | "other", string> = {
  climb: "var(--color-sky)",
  strength: "var(--color-amber)",
  run: "var(--color-brocco)",
  ride: "var(--color-ember)",
  other: "var(--color-lichen)",
};

/** Calendar month-dot marks. */
export const MARK_COLORS = {
  done: "var(--color-brocco)",
  missed: "var(--color-rust)",
  planned: "var(--color-azure)",
  event: "var(--color-plum)",
} as const;
