import type { BreakKind } from "@/lib/labor/types";

/**
 * The names drivers use for their breaks: first break, quick break, second
 * break, plus the meal break. Matches private.break_label in SQL, which writes the
 * office notifications.
 */
const ORDINALS = ["First", "Second", "Third", "Fourth"];

export function breakName(kind: BreakKind, sequence: number): string {
  if (kind === "quick") return "Quick break";
  if (kind === "meal") return "Meal break";
  return sequence >= 1 && sequence <= ORDINALS.length ? `${ORDINALS[sequence - 1]} break` : `Break ${sequence}`;
}

/** The radio context for "10-8 from ... break", when the break has a button. */
export function breakRadioContext(kind: BreakKind, sequence: number): "first_break" | "quick_break" | "second_break" | null {
  if (kind === "quick") return "quick_break";
  if (kind === "meal") return null;
  if (sequence === 1) return "first_break";
  if (sequence === 2) return "second_break";
  return null;
}

/** Where a radio status comes from; set_radio_status turns these into "from first break" and so on. */
export const RADIO_CONTEXTS = [
  "yard",
  "to_break",
  "first_break",
  "to_quick_break",
  "quick_break",
  "second_break",
  "end_of_shift",
] as const;
export type RadioContext = (typeof RADIO_CONTEXTS)[number];
