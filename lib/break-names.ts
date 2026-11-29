/**
 * The names drivers use for their breaks: first break, quick break (the
 * meal), second break. Matches private.break_label in SQL, which writes the
 * office notifications.
 */
const ORDINALS = ["First", "Second", "Third", "Fourth"];

export function breakName(kind: "rest" | "meal", sequence: number): string {
  if (kind === "meal") return "Quick break";
  return sequence >= 1 && sequence <= ORDINALS.length ? `${ORDINALS[sequence - 1]} break` : `Break ${sequence}`;
}

/** The radio context for "10-8 from ... break", when the break has a button. */
export function breakRadioContext(kind: "rest" | "meal", sequence: number): Extract<RadioContext, `${string}_break`> | null {
  if (kind === "meal") return "quick_break";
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
