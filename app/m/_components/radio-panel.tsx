"use client";

import { Check, Radio, Siren } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Card, CardHeader } from "@/components/ui/card";
import { useAction } from "@/components/ui/use-action";
import { breakRadioContext, type RadioContext } from "@/lib/break-names";
import { cn } from "@/lib/cn";
import { fmtTime } from "@/lib/format";
import type { Tables } from "@/lib/supabase/types";
import { setRadioStatus } from "./actions";
import type { TimelineBreak } from "./break-timeline";

export type RadioCode = Pick<Tables<"radio_codes">, "id" | "code" | "label" | "is_alert" | "driver_selectable">;

type StatusButton = { key: string; code: string; context: RadioContext; label: string; note: string };

/** The owner's status calls, in the order a shift runs. */
const STATUS_BUTTONS: StatusButton[] = [
  { key: "yard", code: "10-8", context: "yard", label: "from the yard", note: "from the yard" },
  { key: "to-break", code: "10-39", context: "to_break", label: "going to break", note: "going to" },
  { key: "first", code: "10-8", context: "first_break", label: "from first break", note: "from first break" },
  { key: "to-quick", code: "10-37", context: "to_quick_break", label: "going to quick break", note: "going to" },
  { key: "quick", code: "10-8", context: "quick_break", label: "from quick break", note: "from quick break" },
  { key: "second", code: "10-8", context: "second_break", label: "from second break", note: "from second break" },
  { key: "eos", code: "10-7", context: "end_of_shift", label: "to the yard, end of shift", note: "to the yard, end of shift" },
];

/** Codes with their own buttons or flows. */
const OWN_FLOW = new Set(["10-8", "10-39", "10-37", "10-7", "10-51"]);

export function RadioPanel({
  codes,
  current,
  currentNote,
  currentAt,
  breaks,
  timeZone,
  clock24h,
}: {
  codes: RadioCode[];
  current: string | null;
  currentNote: string | null;
  currentAt: string | null;
  breaks: TimelineBreak[];
  timeZone: string;
  clock24h: boolean;
}) {
  const router = useRouter();
  const [sending, setSending] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const disarm = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [run] = useAction(setRadioStatus, {
    success: (d) =>
      `Sent ${d.code} ${d.label}${d.ended_break ? ". Break ended." : d.started_break ? ". Break started." : ""}`,
  });

  useEffect(() => () => {
    if (disarm.current) clearTimeout(disarm.current);
  }, []);

  const has = (code: string) => codes.some((c) => c.code === code && c.driver_selectable);
  const statusButtons = STATUS_BUTTONS.filter((b) => has(b.code));
  const others = codes.filter((c) => c.driver_selectable && !OWN_FLOW.has(c.code));
  const assist = codes.find((c) => c.code === "10-51");
  const currentCode = codes.find((c) => c.code === current);

  const running = breaks.find((b) => b.started_at && !b.ended_at);
  const runningContext = running ? breakRadioContext(running.kind, running.sequence) : null;

  // Arm a button that needs a second tap (end of shift, alert codes).
  function needsSecondTap(key: string): boolean {
    if (armed === key) return false;
    setArmed(key);
    if (disarm.current) clearTimeout(disarm.current);
    disarm.current = setTimeout(() => setArmed(null), 4000);
    return true;
  }

  async function send(key: string, code: string, context?: RadioContext) {
    setArmed(null);
    setSending(key);
    const res = await run(context ? { code, context } : { code });
    setSending(null);
    if (res.ok && context === "end_of_shift") router.push("/m/end-shift");
  }

  if (!statusButtons.length && !others.length && !assist) return null;

  return (
    <Card>
      <CardHeader
        title="Radio status"
        description={
          current ? (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <Radio className="size-3.5" aria-hidden />
              <span className="font-mono font-semibold text-fg">{current}</span>
              {currentNote ?? currentCode?.label ?? null}
              {currentAt ? <span>· since {fmtTime(currentAt, timeZone, clock24h)}</span> : null}
            </span>
          ) : (
            "No status sent yet this shift. Admins, dispatchers and supervisors see every call."
          )
        }
      />
      <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-4">
        {statusButtons.map((b) => {
          // 10-8 has several buttons, told apart by the note ("from first break").
          const isCurrent = current === b.code && (b.code !== "10-8" || currentNote === b.note);
          const isArmed = armed === b.key;
          const suggested = runningContext === b.context;
          const isEnd = b.context === "end_of_shift";
          return (
            <button
              key={b.key}
              type="button"
              disabled={sending !== null}
              aria-pressed={isCurrent}
              aria-label={isArmed ? `Tap again to send ${b.code} ${b.label}` : `${b.code} ${b.label}`}
              onClick={() => {
                if (isEnd && needsSecondTap(b.key)) return;
                void send(b.key, b.code, b.context);
              }}
              className={cn(
                "relative flex min-h-[88px] flex-col items-center justify-center gap-1 rounded-[var(--radius-control)] border px-2 py-2 text-center transition-colors disabled:opacity-60",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isArmed
                  ? "border-warning bg-warning text-white"
                  : suggested
                    ? "border-primary bg-primary text-primary-fg"
                    : isCurrent
                      ? "border-primary bg-primary-soft text-primary"
                      : isEnd
                        ? "border-warning/40 bg-warning-soft text-warning hover:border-warning"
                        : "border-border bg-surface text-fg hover:bg-surface-2",
              )}
            >
              {isCurrent ? <Check className="absolute right-1.5 top-1.5 size-3.5" aria-hidden /> : null}
              <span className="font-mono text-2xl font-semibold tabular">
                {sending === b.key ? (
                  <span className="inline-block size-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                ) : (
                  b.code
                )}
              </span>
              <span className="text-sm font-medium leading-tight">
                {isArmed ? "Tap again to send" : suggested ? `${b.label} · ends break` : b.label}
              </span>
            </button>
          );
        })}

        {others.map((c) => {
          const isCurrent = c.code === current && !currentNote;
          const isArmed = armed === c.code;
          return (
            <button
              key={c.id}
              type="button"
              disabled={sending !== null}
              aria-pressed={isCurrent}
              aria-label={isArmed ? `Tap again to send ${c.code} ${c.label}` : `${c.code} ${c.label}`}
              onClick={() => {
                if (c.is_alert && needsSecondTap(c.code)) return;
                void send(c.code, c.code);
              }}
              className={cn(
                "relative flex min-h-[88px] flex-col items-center justify-center gap-1 rounded-[var(--radius-control)] border px-2 py-2 text-center transition-colors disabled:opacity-60",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isArmed
                  ? "border-danger bg-danger text-white"
                  : isCurrent
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-border bg-surface text-fg hover:bg-surface-2",
              )}
            >
              {isCurrent ? <Check className="absolute right-1.5 top-1.5 size-3.5" aria-hidden /> : null}
              <span className="font-mono text-2xl font-semibold tabular">{sending === c.code ? "…" : c.code}</span>
              <span className="text-sm font-medium leading-tight">{isArmed ? "Tap again to send" : c.label}</span>
            </button>
          );
        })}

        {assist ? (
          <Link
            href="/m/assist"
            className={cn(
              "relative flex min-h-[88px] flex-col items-center justify-center gap-1 rounded-[var(--radius-control)] border px-2 py-2 text-center transition-colors",
              "border-danger/40 bg-danger-soft text-danger hover:border-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
          >
            <span className="inline-flex items-center gap-1.5 font-mono text-2xl font-semibold tabular">
              <Siren className="size-5" aria-hidden />
              10-51
            </span>
            <span className="text-sm font-medium leading-tight">Passenger details to dispatch</span>
          </Link>
        ) : null}
      </div>

    </Card>
  );
}
