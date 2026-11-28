"use client";

import { Coffee, Utensils } from "lucide-react";
import { useNow } from "@/components/field/use-now";
import { Card } from "@/components/ui/card";
import { breakName } from "@/lib/break-names";
import { cn } from "@/lib/cn";
import { fmtTime } from "@/lib/format";
import type { TimelineBreak } from "./break-timeline";

function clockParts(ms: number, timeZone: string, clock24h: boolean) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: clock24h ? "h23" : "h12",
  }).formatToParts(new Date(ms));
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? "";
  return { hm: `${get("hour")}:${get("minute")}`, s: get("second"), period: get("dayPeriod") };
}

/**
 * The driver dashboard's always-on clock, with the first break, quick break
 * and second break times from the shift's plan beside it.
 */
export function DashboardClock({
  greeting,
  dateLabel,
  timeZone,
  clock24h,
  breaks,
  clockedIn,
}: {
  greeting: string;
  dateLabel: string;
  timeZone: string;
  clock24h: boolean;
  breaks: TimelineBreak[];
  clockedIn: boolean;
}) {
  const now = useNow();
  const clock = now ? clockParts(now, timeZone, clock24h) : null;
  const ordered = [...breaks].sort(
    (a, b) => new Date(a.window_start ?? a.started_at ?? 0).getTime() - new Date(b.window_start ?? b.started_at ?? 0).getTime(),
  );
  const fmt = (d: string | null) => fmtTime(d, timeZone, clock24h);

  return (
    <Card className="overflow-hidden">
      <div className="grid gap-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="px-5 py-5">
          <p className="text-lg font-semibold tracking-tight text-fg">{greeting}</p>
          <p className="text-sm text-muted">{dateLabel}</p>
          <p
            className="mt-3 flex items-baseline gap-2 font-mono font-semibold tabular tracking-tight text-fg"
            aria-label={clock ? `Time now ${clock.hm} ${clock.period}` : undefined}
            role="timer"
            suppressHydrationWarning
          >
            <span className="text-7xl leading-none sm:text-8xl">{clock ? clock.hm : "--:--"}</span>
            <span className="text-2xl text-muted sm:text-3xl">{clock ? clock.s : "--"}</span>
            {clock?.period ? <span className="text-2xl text-muted sm:text-3xl">{clock.period}</span> : null}
          </p>
        </div>

        <div className="border-t border-border bg-surface-2/60 px-5 py-4 md:border-l md:border-t-0">
          <p className="text-sm font-semibold text-fg">Your breaks today</p>
          {!clockedIn ? (
            <p className="mt-2 text-sm text-muted">Clock in at the kiosk. Your first break opens 2 hours later and your second 6 hours later.</p>
          ) : ordered.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No breaks planned for this shift.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2.5">
              {ordered.map((b) => {
                const done = Boolean(b.ended_at);
                const running = Boolean(b.started_at && !b.ended_at);
                const missed = !b.started_at && b.status === "missed";
                return (
                  <li key={b.id} className="flex items-center gap-3">
                    <span
                      className={cn(
                        "flex size-8 shrink-0 items-center justify-center rounded-full",
                        done ? "bg-success-soft text-success" : running ? "bg-primary-soft text-primary" : "bg-surface text-muted",
                      )}
                      aria-hidden
                    >
                      {b.kind === "meal" ? <Utensils className="size-4" /> : <Coffee className="size-4" />}
                    </span>
                    <span className="min-w-0 flex-1 whitespace-nowrap text-base font-medium text-fg">{breakName(b.kind, b.sequence)}</span>
                    <span className={cn("whitespace-nowrap font-mono text-lg font-semibold tabular sm:text-xl", done ? "text-muted line-through" : "text-fg")}>
                      {b.started_at ? fmt(b.started_at) : b.window_start ? fmt(b.window_start) : "Any time"}
                    </span>
                    <span className={cn("w-14 text-right text-xs", missed ? "font-medium text-danger" : "text-muted")}>
                      {done ? "Taken" : running ? "Now" : missed ? "Missed" : "Opens"}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
