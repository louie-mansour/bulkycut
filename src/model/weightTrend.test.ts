import { describe, expect, it } from "vitest";
import { isOnPace, weightTrend, type DatedWeight } from "./weightTrend.js";

const TODAY = "2026-12-28";

describe("weightTrend", () => {
  it("has no trend without weigh-ins", () => {
    expect(weightTrend([], TODAY)).toBeUndefined();
  });

  it("starts at the first weigh-in", () => {
    expect(weightTrend([{ logDate: TODAY, weightLb: 182 }], TODAY)).toEqual({
      weightLb: 182,
      changeSinceLastWeekLb: undefined,
      ratePctPerWeek: undefined,
    });
  });

  describe("trend weight", () => {
    it("moves a tenth of the way to each weigh-in", () => {
      const weighIns = [
        { logDate: "2026-12-26", weightLb: 180 },
        { logDate: "2026-12-27", weightLb: 182 },
        { logDate: "2026-12-28", weightLb: 181 },
      ];
      // 180 → 180.2 → 180.28
      expect(weightTrend(weighIns, TODAY)!.weightLb).toBeCloseTo(180.28);
    });

    it("is carried unchanged across missed days", () => {
      const weighIns = [
        { logDate: "2026-12-01", weightLb: 180 },
        { logDate: "2026-12-28", weightLb: 182 },
      ];
      expect(weightTrend(weighIns, TODAY)!.weightLb).toBeCloseTo(180.2);
    });

    it("doesn't depend on the order of the weigh-ins", () => {
      const weighIns = [
        { logDate: "2026-12-28", weightLb: 182 },
        { logDate: "2026-12-27", weightLb: 180 },
      ];
      expect(weightTrend(weighIns, TODAY)!.weightLb).toBeCloseTo(180.2);
    });

    it("leaves out weigh-ins dated after today", () => {
      const weighIns = [
        { logDate: "2026-12-28", weightLb: 180 },
        { logDate: "2026-12-29", weightLb: 190 },
      ];
      expect(weightTrend(weighIns, TODAY)!.weightLb).toBe(180);
    });
  });

  describe("change since last week", () => {
    it("compares with the trend as it was 7 days ago", () => {
      const weighIns = [
        { logDate: "2026-12-20", weightLb: 180 },
        { logDate: "2026-12-21", weightLb: 182 },
        { logDate: "2026-12-22", weightLb: 190.2 },
      ];
      // 180.2 on the 21st, 181.2 since
      expect(weightTrend(weighIns, TODAY)!.changeSinceLastWeekLb).toBeCloseTo(1);
    });

    it("is unknown when the first weigh-in is less than 7 days old", () => {
      const weighIns = [
        { logDate: "2026-12-22", weightLb: 180 },
        { logDate: "2026-12-28", weightLb: 182 },
      ];
      expect(weightTrend(weighIns, TODAY)!.changeSinceLastWeekLb).toBeUndefined();
    });
  });

  describe("weekly rate", () => {
    it("is the slope of the raw weigh-ins, as a percentage of the trend weight", () => {
      const weighIns = daily("2026-12-15", 14, (day) => 180 + day * 0.1);
      const { weightLb, ratePctPerWeek } = weightTrend(weighIns, TODAY)!;
      expect(ratePctPerWeek).toBeCloseTo((0.7 / weightLb) * 100);
    });

    it("fits a least-squares line through uneven, noisy weigh-ins", () => {
      const weighIns = [
        { logDate: "2026-12-18", weightLb: 200 },
        { logDate: "2026-12-20", weightLb: 201 },
        { logDate: "2026-12-24", weightLb: 199 },
        { logDate: "2026-12-28", weightLb: 198 },
      ];
      // Days 0, 2, 6, 10 average 4.5; Σ(x−x̄)(y−ȳ) = −15 and Σ(x−x̄)² = 59
      const { weightLb, ratePctPerWeek } = weightTrend(weighIns, TODAY)!;
      expect(ratePctPerWeek).toBeCloseTo(((-15 / 59) * 7 * 100) / weightLb);
    });

    it("only counts the last 14 days", () => {
      const steady = daily("2026-12-15", 14, () => 180);
      expect(weightTrend([{ logDate: "2026-12-14", weightLb: 220 }, ...steady], TODAY)!.ratePctPerWeek).toBeCloseTo(0);
    });

    it("is unknown with fewer than 4 weigh-ins", () => {
      const weighIns = ["2026-12-16", "2026-12-22", "2026-12-28"].map((logDate) => ({ logDate, weightLb: 180 }));
      expect(weightTrend(weighIns, TODAY)!.ratePctPerWeek).toBeUndefined();
    });

    it("is unknown until the weigh-ins are 7 days apart", () => {
      expect(weightTrend(daily("2026-12-22", 7, () => 180), TODAY)!.ratePctPerWeek).toBeUndefined();
      expect(weightTrend(daily("2026-12-21", 8, () => 180), TODAY)!.ratePctPerWeek).toBeCloseTo(0);
    });
  });
});

describe("isOnPace", () => {
  it.each([
    [0.16, 0.25, true],
    [0.34, 0.25, true],
    [0.14, 0.25, false],
    [0.36, 0.25, false],
    [-0.84, -0.75, true],
    [-0.86, -0.75, false],
    [-0.64, -0.75, false],
    [0.75, -0.75, false],
    [0.09, 0, true],
    [-0.11, 0, false],
  ])("at %d%% a week against a target of %d%%: %s", (rate, target, expected) => {
    expect(isOnPace(rate, target)).toBe(expected);
  });
});

function daily(firstDate: string, count: number, weightOn: (day: number) => number): DatedWeight[] {
  return Array.from({ length: count }, (_, day) => {
    const date = new Date(`${firstDate}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + day);
    return { logDate: date.toISOString().slice(0, 10), weightLb: weightOn(day) };
  });
}
