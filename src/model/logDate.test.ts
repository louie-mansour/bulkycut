import { describe, expect, it } from "vitest";
import { lastDays, logDateOf, previousDate } from "./logDate.js";

const toronto = "America/Toronto";

describe("logDateOf", () => {
  it("uses the local calendar date during the day", () => {
    expect(logDateOf(new Date("2026-12-21T12:00:00Z"), "UTC")).toBe("2026-12-21");
  });

  it("counts 1:00 am toward the previous day", () => {
    expect(logDateOf(new Date("2026-12-21T01:00:00Z"), "UTC")).toBe("2026-12-20");
  });

  it("rolls over to the new day at exactly 3:00 am", () => {
    expect(logDateOf(new Date("2026-12-21T02:59:59.999Z"), "UTC")).toBe("2026-12-20");
    expect(logDateOf(new Date("2026-12-21T03:00:00Z"), "UTC")).toBe("2026-12-21");
  });

  it("counts midnight toward the previous day", () => {
    expect(logDateOf(new Date("2026-12-21T00:00:00Z"), "UTC")).toBe("2026-12-20");
  });

  it("uses local time in the given timezone, not UTC", () => {
    // 04:00 UTC is 23:00 the evening before in Toronto (EST, UTC−5).
    const instant = new Date("2026-12-21T04:00:00Z");

    expect(logDateOf(instant, "UTC")).toBe("2026-12-21");
    expect(logDateOf(instant, toronto)).toBe("2026-12-20");
  });

  it("applies the 3:00 am rollover in local time", () => {
    expect(logDateOf(new Date("2026-12-21T07:59:00Z"), toronto)).toBe("2026-12-20");
    expect(logDateOf(new Date("2026-12-21T08:00:00Z"), toronto)).toBe("2026-12-21");
  });

  it("rolls back across a month and year boundary", () => {
    expect(logDateOf(new Date("2027-01-01T01:30:00Z"), "UTC")).toBe("2026-12-31");
  });

  it("rolls back to 29 February in a leap year", () => {
    expect(logDateOf(new Date("2028-03-01T01:00:00Z"), "UTC")).toBe("2028-02-29");
  });

  it("uses a timezone ahead of UTC", () => {
    // 14:30 UTC on the 20th is 03:30 on the 21st in Auckland (NZDT, UTC+13).
    expect(logDateOf(new Date("2026-12-20T14:30:00Z"), "Pacific/Auckland")).toBe("2026-12-21");
    expect(logDateOf(new Date("2026-12-20T13:30:00Z"), "Pacific/Auckland")).toBe("2026-12-20");
  });

  describe("on the day clocks spring forward (Toronto, 14 Mar 2027, 02:00 → 03:00)", () => {
    it("counts 1:30 am toward the previous day", () => {
      expect(logDateOf(new Date("2027-03-14T06:30:00Z"), toronto)).toBe("2027-03-13");
    });

    it("counts 3:30 am, two hours of clock time but one real hour after 1:30, toward the new day", () => {
      expect(logDateOf(new Date("2027-03-14T07:30:00Z"), toronto)).toBe("2027-03-14");
    });
  });

  describe("on the day clocks fall back (Toronto, 1 Nov 2026, 02:00 → 01:00)", () => {
    it("counts both 1:30 ams toward the previous day", () => {
      expect(logDateOf(new Date("2026-11-01T05:30:00Z"), toronto)).toBe("2026-10-31");
      expect(logDateOf(new Date("2026-11-01T06:30:00Z"), toronto)).toBe("2026-10-31");
    });

    it("counts 2:30 am toward the previous day", () => {
      expect(logDateOf(new Date("2026-11-01T07:30:00Z"), toronto)).toBe("2026-10-31");
    });

    it("rolls over at 3:00 am local, four real hours after midnight", () => {
      expect(logDateOf(new Date("2026-11-01T08:00:00Z"), toronto)).toBe("2026-11-01");
    });
  });

  it("rejects an unknown timezone", () => {
    expect(() => logDateOf(new Date("2026-12-21T12:00:00Z"), "Mars/Olympus_Mons")).toThrow(RangeError);
  });
});

describe("lastDays", () => {
  it("ends with today, across a year boundary", () => {
    expect(lastDays("2027-01-01", 3)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });
});

describe("previousDate", () => {
  it("steps back across a month and a year boundary", () => {
    expect(previousDate("2026-03-01")).toBe("2026-02-28");
    expect(previousDate("2027-01-01")).toBe("2026-12-31");
  });
});
