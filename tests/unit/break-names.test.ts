import { describe, expect, it } from "vitest";
import { breakName, breakRadioContext } from "@/lib/break-names";

describe("breakName", () => {
  it("names breaks the way drivers say them", () => {
    expect(breakName("rest", 1)).toBe("First break");
    expect(breakName("quick", 1)).toBe("Quick break");
    expect(breakName("meal", 1)).toBe("Meal break");
    expect(breakName("rest", 2)).toBe("Second break");
    expect(breakName("rest", 4)).toBe("Fourth break");
    expect(breakName("rest", 5)).toBe("Break 5");
  });
});

describe("breakRadioContext", () => {
  it("maps a break to its 10-8 button", () => {
    expect(breakRadioContext("rest", 1)).toBe("first_break");
    expect(breakRadioContext("quick", 1)).toBe("quick_break");
    expect(breakRadioContext("meal", 1)).toBeNull();
    expect(breakRadioContext("rest", 2)).toBe("second_break");
    expect(breakRadioContext("rest", 3)).toBeNull();
  });
});
