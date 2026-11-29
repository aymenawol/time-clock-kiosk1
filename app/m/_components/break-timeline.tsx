"use client";

import { Coffee, Timer, TimerReset, Utensils } from "lucide-react";
import { BreakStatusPill } from "@/components/domain/status";
import { Countdown } from "@/components/field/ticker";
import { useNow } from "@/components/field/use-now";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { useAction } from "@/components/ui/use-action";
import { cn } from "@/lib/cn";
import { breakName, breakRadioContext } from "@/lib/break-names";
import { fmtMinutes, fmtTime } from "@/lib/format";
import type { BreakKind } from "@/lib/labor/types";
import type { Break } from "@/lib/supabase/types";
import { endBreak, setRadioStatus, startBreak } from "./actions";

export type TimelineBreak = Pick<
  Break,
  "id" | "kind" | "sequence" | "paid" | "planned_minutes" | "window_start" | "window_end" | "started_at" | "ended_at" | "status"
>;


function WindowHint({ b, tz, clock24h }: { b: TimelineBreak; tz: string; clock24h: boolean }) {
  const now = useNow();
  if (b.status !== "planned" || !b.window_start || !now) return null;
  const start = new Date(b.window_start).getTime();
  const end = b.window_end ? new Date(b.window_end).getTime() : null;
  if (now < start) {
    const mins = (start - now) / 60_000;
    return <span className="text-xs text-muted">{mins <= 60 ? `Opens in ${fmtMinutes(Math.ceil(mins))}` : `Opens ${fmtTime(start, tz, clock24h)}`}</span>;
  }
  if (end && now > end) return <Badge tone="danger">Window closed</Badge>;
  return (
    <Badge tone="warning" dot>
      Take it now{end ? ` · until ${fmtTime(end, tz, clock24h)}` : ""}
    </Badge>
  );
}

/** Coffee = break, timer = quick break, utensils = meal. */
export function BreakIcon({ kind, className }: { kind: BreakKind; className?: string }) {
  if (kind === "quick") return <Timer className={className} aria-hidden />;
  if (kind === "meal") return <Utensils className={className} aria-hidden />;
  return <Coffee className={className} aria-hidden />;
}

export function BreakTimeline({
  breaks,
  timeZone,
  clock24h,
  mealWaived,
  canRadio = false,
  radioStart = false,
}: {
  breaks: TimelineBreak[];
  timeZone: string;
  clock24h: boolean;
  mealWaived: boolean;
  /** Drivers end a break by radioing "10-8 from ... break". */
  canRadio?: boolean;
  /** Drivers start a break by radioing 10-39 (break) or 10-37 (quick break). */
  radioStart?: boolean;
}) {
  const [runStart, starting] = useAction(startBreak, { success: "Break started. Dispatch has been told." });
  const [runEnd, ending] = useAction(endBreak, { success: "Break ended. Dispatch has been told." });
  const [runRadio, radioing] = useAction(setRadioStatus, {
    success: (d) => `Sent ${d.code} ${d.label}.${d.ended_break ? " Break ended." : d.started_break ? " Break started." : ""}`,
  });
  const begin = (kind: BreakKind) =>
    radioStart && kind !== "meal"
      ? runRadio(kind === "rest" ? { code: "10-39", context: "to_break" } : { code: "10-37", context: "to_quick_break" })
      : runStart({ kind });
  const busy = starting || ending || radioing;

  const current = breaks.find((b) => b.started_at && !b.ended_at) ?? null;
  const hasMeal = breaks.some((b) => b.kind === "meal");
  const showMeal = hasMeal || !mealWaived;
  const fmt = (d: string | null) => fmtTime(d, timeZone, clock24h);
  const backContext = current && canRadio ? breakRadioContext(current.kind, current.sequence) : null;

  return (
    <Card>
      <CardHeader
        title="Breaks"
        description={breaks.length ? `${breaks.filter((b) => b.ended_at).length} of ${breaks.length} taken` : "No breaks planned for this shift"}
      />
      {current ? (
        <div className="border-b border-border px-4 py-4" aria-live="polite">
          <Countdown
            until={new Date(current.started_at!).getTime() + current.planned_minutes * 60_000}
            render={(text, over) => (
              <div
                className={cn(
                  "rounded-[var(--radius-card)] px-4 py-4 text-center",
                  over ? "bg-danger-soft text-danger" : "bg-primary-soft text-primary",
                )}
              >
                <p className="text-sm font-medium">
                  {breakName(current.kind, current.sequence)} · {current.planned_minutes} min{current.paid ? " paid" : " unpaid"}
                </p>
                <p className="mt-1 font-mono text-5xl font-semibold tabular tracking-tight" suppressHydrationWarning>
                  {text}
                </p>
                <p className="mt-1 text-sm">
                  {over
                    ? "Your break is over. End it now."
                    : `Started ${fmt(current.started_at)} · ends ${fmt(
                        new Date(new Date(current.started_at!).getTime() + current.planned_minutes * 60_000).toISOString(),
                      )}`}
                </p>
              </div>
            )}
          />
          {backContext ? (
            <>
              <Button
                size="xl"
                className="mt-3 w-full"
                loading={radioing}
                disabled={busy}
                onClick={() => void runRadio({ code: "10-8", context: backContext })}
              >
                <TimerReset /> 10-8 from {breakName(current!.kind, current!.sequence).toLowerCase()}
              </Button>
              <Button variant="ghost" className="mt-1 w-full" loading={ending} disabled={busy} onClick={() => void runEnd({})}>
                End break without a radio call
              </Button>
            </>
          ) : (
            <Button size="xl" className="mt-3 w-full" loading={ending} disabled={busy} onClick={() => void runEnd({})}>
              <TimerReset /> End break
            </Button>
          )}
        </div>
      ) : null}

      {breaks.length ? (
        <ol className="divide-y divide-border">
          {breaks.map((b) => (
            <li key={b.id} className={cn("flex items-start gap-3 px-4 py-3", b.id === current?.id && "bg-surface-2")}>
              <span
                className={cn(
                  "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full",
                  b.ended_at ? "bg-success-soft text-success" : "bg-surface-2 text-muted",
                )}
                aria-hidden
              >
                <BreakIcon kind={b.kind} className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-fg">{breakName(b.kind, b.sequence)}</p>
                  <span className="text-xs text-muted">
                    {b.planned_minutes} min · {b.paid ? "paid" : "unpaid"}
                  </span>
                </div>
                <p className="mt-0.5 text-sm text-muted tabular">
                  {b.started_at
                    ? `Taken ${fmt(b.started_at)}${b.ended_at ? ` – ${fmt(b.ended_at)}` : " – now"}`
                    : b.window_start
                      ? `Window ${fmt(b.window_start)} – ${fmt(b.window_end)}`
                      : "Any time during the shift"}
                </p>
                <div className="mt-1">
                  <WindowHint b={b} tz={timeZone} clock24h={clock24h} />
                </div>
              </div>
              <BreakStatusPill status={b.status} />
            </li>
          ))}
        </ol>
      ) : null}

      {!current ? (
        <div className={cn("grid grid-cols-1 gap-2 p-4 sm:grid-cols-2", showMeal && "lg:grid-cols-3", breaks.length && "border-t border-border")}>
          <Button
            size="lg"
            variant="secondary"
            loading={starting || radioing}
            disabled={busy}
            onClick={() => void begin("rest")}
          >
            <Coffee /> {radioStart ? "10-39 Going to break" : "Start break"}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            loading={starting || radioing}
            disabled={busy}
            onClick={() => void begin("quick")}
          >
            <Timer /> {radioStart ? "10-37 Going to quick break" : "Start quick break"}
          </Button>
          {showMeal ? (
            <Button
              size="lg"
              variant="secondary"
              loading={starting || radioing}
              disabled={busy}
              onClick={() => void begin("meal")}
            >
              <Utensils /> Start meal break
            </Button>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
