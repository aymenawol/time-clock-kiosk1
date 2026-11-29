import { describe, expect, it } from "vitest";
import { mealRequired, planBreaks, requiredRestBreaks } from "@/lib/labor/breaks";

const policy = { restMinutes: 10, mealMinutes: 30, windowMinutes: 45 };
const clockIn = new Date("2026-11-09T06:00:00-08:00");
const h = (x: number) => x * 60;

describe("requiredRestBreaks (NAC 608.145)", () => {
  it.each([
    [h(3) + 29, 0],
    [h(3.5), 1],
    [h(6) + 59, 1],
    [h(7), 2],
    [h(10) + 59, 2],
    [h(11), 3],
    [h(14) + 59, 3],
    [h(15), 4],
    [h(19), 5],
  ])("%i worked minutes -> %i rest breaks", (minutes, expected) => {
    expect(requiredRestBreaks(minutes)).toBe(expected);
  });
});

describe("mealRequired (NRS 608.019)", () => {
  it("is required from 8 hours on duty", () => {
    expect(mealRequired(479)).toBe(false);
    expect(mealRequired(480)).toBe(true);
  });
});

describe("planBreaks", () => {
  it("plans no breaks for a 3-hour shift", () => {
    expect(planBreaks(clockIn, h(3), policy)).toEqual([]);
  });

  it("plans one paid rest break for a 4-hour shift", () => {
    const plan = planBreaks(clockIn, h(4), policy);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ kind: "rest", paid: true, plannedMinutes: 10 });
  });

  it("plans a meal and two rest breaks for an 8.5-hour shift", () => {
    const plan = planBreaks(clockIn, h(8.5), policy);
    expect(plan.map((b) => b.kind)).toEqual(["rest", "meal", "rest"]);
    const meal = plan.find((b) => b.kind === "meal")!;
    expect(meal.paid).toBe(false);
    expect(meal.plannedMinutes).toBe(30);
  });

  it("plans three rest breaks and a meal for a 12-hour shift", () => {
    const plan = planBreaks(clockIn, h(12), policy);
    expect(plan.filter((b) => b.kind === "rest")).toHaveLength(3);
    expect(plan.filter((b) => b.kind === "meal")).toHaveLength(1);
  });

  it("keeps every window inside the shift and ordered", () => {
    for (const len of [h(4), h(6), h(8), h(10), h(12)]) {
      const plan = planBreaks(clockIn, len, policy);
      const end = clockIn.getTime() + len * 60_000;
      let prev = 0;
      for (const b of plan) {
        expect(b.windowStart.getTime()).toBeGreaterThanOrEqual(clockIn.getTime());
        expect(b.windowEnd.getTime() + b.plannedMinutes * 60_000).toBeLessThanOrEqual(end);
        expect(b.windowEnd.getTime()).toBeGreaterThanOrEqual(b.windowStart.getTime());
        expect(b.windowStart.getTime()).toBeGreaterThanOrEqual(prev);
        prev = b.windowStart.getTime();
      }
    }
  });
});

describe("planBreaks: fixed_two schedule (2 h and 6 h after clock-in)", () => {
  const v0 = { ...policy, restMinutes: 15, restPolicy: "fixed_two" as const, firstBreakAfterMinutes: 120, secondBreakAfterMinutes: 360 };
  const min = (d: Date) => (d.getTime() - clockIn.getTime()) / 60_000;

  it("opens break 1 at +2 h and break 2 at +6 h, 45-minute windows", () => {
    const rests = planBreaks(clockIn, h(8), v0).filter((b) => b.kind === "rest");
    expect(rests.map((b) => [min(b.windowStart), min(b.windowEnd)])).toEqual([
      [120, 165],
      [360, 405],
    ]);
    expect(rests.every((b) => b.plannedMinutes === 15 && b.paid)).toBe(true);
  });

  it("puts the quick break (meal) between break 1 and break 2, on 8-hour shifts only", () => {
    const meal = planBreaks(clockIn, h(8), v0).find((b) => b.kind === "meal");
    expect(meal && min(meal.windowStart)).toBe(217.5);
    expect(planBreaks(clockIn, h(6), v0).some((b) => b.kind === "meal")).toBe(false);
  });

  it("keeps break 2 at +6 h on a longer shift", () => {
    const rests = planBreaks(clockIn, h(10), v0).filter((b) => b.kind === "rest");
    expect(rests.map((b) => min(b.windowStart))).toEqual([120, 360]);
  });

  it("keeps two rest breaks under 11 hours worked and adds a third at 11", () => {
    // 11 h shift minus the 30-minute meal = 10.5 h worked; 11.5 h shift = 11 h worked.
    expect(planBreaks(clockIn, h(11), v0).filter((b) => b.kind === "rest")).toHaveLength(2);
    expect(planBreaks(clockIn, h(11.5), v0).filter((b) => b.kind === "rest")).toHaveLength(3);
  });

  it("tops up to the Nevada minimum on long shifts after break 2, keeping breaks 1 and 2 in place", () => {
    for (const [len, want] of [
      [12, 3],
      [16, 4],
    ] as const) {
      const plan = planBreaks(clockIn, h(len), v0);
      const rests = plan.filter((b) => b.kind === "rest");
      expect(rests).toHaveLength(want);
      expect(rests.map((b) => b.sequence)).toEqual(Array.from({ length: want }, (_, i) => i + 1));
      expect(min(rests[0].windowStart)).toBe(120);
      expect(min(rests[1].windowStart)).toBe(360);
      for (const r of rests.slice(2)) expect(min(r.windowStart)).toBeGreaterThan(360);
      // No two breaks (meal included) open within one window of each other.
      const starts = plan.map((b) => min(b.windowStart)).sort((a, b) => a - b);
      for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(45);
    }
  });
});

describe("planBreaks: quick break", () => {
  const owner = {
    ...policy,
    restMinutes: 15,
    quickMinutes: 10,
    restPolicy: "fixed_two" as const,
    firstBreakAfterMinutes: 120,
    secondBreakAfterMinutes: 360,
  };
  const min = (d: Date) => (d.getTime() - clockIn.getTime()) / 60_000;

  it("orders an 8-hour shift: first break, quick break, meal, second break", () => {
    const plan = planBreaks(clockIn, h(8), owner);
    expect(plan.map((b) => [b.kind, min(b.windowStart), b.plannedMinutes, b.paid])).toEqual([
      ["rest", 120, 15, true],
      ["quick", 200, 10, true],
      ["meal", 280, 30, false],
      ["rest", 360, 15, true],
    ]);
  });

  it("puts the quick break halfway between breaks 1 and 2 when there is no meal", () => {
    const plan = planBreaks(clockIn, h(7.5), owner);
    expect(plan.map((b) => [b.kind, min(b.windowStart)])).toEqual([
      ["rest", 120],
      ["quick", 240],
      ["rest", 360],
    ]);
  });

  it("counts the quick break toward the Nevada rest minimum", () => {
    // 12 h minus the meal = 11.5 h worked: Nevada needs 3 rests; rest, quick, rest covers it.
    expect(planBreaks(clockIn, h(12), owner).filter((b) => b.kind !== "meal")).toHaveLength(3);
    // 16 h minus the meal = 15.5 h worked: 4 needed, so one extra break goes after break 2.
    const rests = planBreaks(clockIn, h(16), owner).filter((b) => b.kind === "rest");
    expect(rests.map((b) => b.sequence)).toEqual([1, 2, 3]);
    expect(min(rests[2].windowStart)).toBeGreaterThan(360);
  });
});
