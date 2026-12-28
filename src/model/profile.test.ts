import { describe, expect, it } from "vitest";
import {
  applyProfileUpdate,
  missingProfileFields,
  nextSetupQuestion,
  type Profile,
  type ProfileUpdate,
} from "./profile.js";

const TODAY = "2026-12-28";

describe("applyProfileUpdate", () => {
  it("keeps only the details the update gives", () => {
    expect(apply({ sex: "male", heightCm: 180 })).toEqual({
      changes: { sex: "male", heightCm: 180 },
      rejections: [],
    });
  });

  it("leaves undefined details out of the changes", () => {
    expect(Object.keys(apply({ sex: "male", heightCm: undefined }).changes)).toEqual(["sex"]);
  });

  it("saves the valid details when another is rejected", () => {
    expect(apply({ sex: "female", heightCm: 18 })).toEqual({
      changes: { sex: "female" },
      rejections: [{ field: "heightCm", reason: "outOfRange" }],
    });
  });

  it.each<[string, ProfileUpdate]>([
    ["a height at the lower limit", { heightCm: 120 }],
    ["a height at the upper limit", { heightCm: 230 }],
    ["a weight at the lower limit", { weightLb: 70 }],
    ["a weight at the upper limit", { weightLb: 700 }],
    ["an 18th birthday today", { birthDate: "2008-12-28" }],
    ["someone still 100 years old", { birthDate: "1925-12-29" }],
  ])("accepts %s", (_, update) => {
    expect(apply(update)).toEqual({ changes: update, rejections: [] });
  });

  it.each<[string, ProfileUpdate]>([
    ["a height below the limit", { heightCm: 119.9 }],
    ["a height above the limit", { heightCm: 230.1 }],
    ["a weight below the limit", { weightLb: 69.9 }],
    ["a weight above the limit", { weightLb: 700.1 }],
    ["an 18th birthday tomorrow", { birthDate: "2008-12-29" }],
    ["a 101st birthday today", { birthDate: "1925-12-28" }],
    ["a birth date in the future", { birthDate: "2030-01-01" }],
  ])("rejects %s", (_, update) => {
    const [field] = Object.keys(update);
    expect(apply(update)).toEqual({ changes: {}, rejections: [{ field, reason: "outOfRange" }] });
  });

  describe("goal and target rate", () => {
    it.each([
      ["bulk", 0.25],
      ["cut", -0.75],
      ["maintain", 0],
    ] as const)("defaults the rate of a %s to %d%% a week", (goal, targetRatePctPerWeek) => {
      expect(apply({ goal }).changes).toEqual({ goal, targetRatePctPerWeek });
    });

    it("resets the rate to the default when the goal changes", () => {
      const profile: Profile = { goal: "bulk", targetRatePctPerWeek: 0.5 };
      expect(apply({ goal: "cut" }, profile).changes).toEqual({ goal: "cut", targetRatePctPerWeek: -0.75 });
    });

    it("keeps the rate when the same goal is given again", () => {
      const profile: Profile = { goal: "bulk", targetRatePctPerWeek: 0.5 };
      expect(apply({ goal: "bulk" }, profile).changes).toEqual({ goal: "bulk" });
    });

    it("takes the rate's sign from the goal", () => {
      const targetRate = { amount: 0.5, unit: "percent" } as const;
      expect(apply({ goal: "cut", targetRate }).changes.targetRatePctPerWeek).toBe(-0.5);
      expect(apply({ targetRate }, { goal: "bulk" }).changes).toEqual({ targetRatePctPerWeek: 0.5 });
    });

    it("converts a rate in lb or kg using the current weight", () => {
      const profile: Profile = { goal: "cut", weightLb: 200 };
      expect(apply({ targetRate: { amount: 1, unit: "lb" } }, profile).changes.targetRatePctPerWeek).toBeCloseTo(-0.5);
      expect(apply({ targetRate: { amount: 0.5, unit: "kg" } }, profile).changes.targetRatePctPerWeek).toBeCloseTo(
        -0.551,
      );
    });

    it("converts using a weight given in the same update", () => {
      const update: ProfileUpdate = { goal: "cut", weightLb: 100, targetRate: { amount: 1, unit: "lb" } };
      expect(apply(update, { weightLb: 200 }).changes.targetRatePctPerWeek).toBeCloseTo(-1);
    });

    it("rejects a rate when there's no goal", () => {
      expect(apply({ targetRate: { amount: 0.5, unit: "percent" } })).toEqual({
        changes: {},
        rejections: [{ field: "targetRatePctPerWeek", reason: "needsGoal" }],
      });
    });

    it("rejects a rate in lb when there's no weight, and falls back to the default", () => {
      expect(apply({ goal: "cut", targetRate: { amount: 1, unit: "lb" } })).toEqual({
        changes: { goal: "cut", targetRatePctPerWeek: -0.75 },
        rejections: [{ field: "targetRatePctPerWeek", reason: "needsWeight" }],
      });
    });

    it.each([
      ["bulk", 1, 1.01],
      ["cut", 1.5, 1.51],
    ] as const)("limits a %s to %d%% a week", (goal, highest, tooHigh) => {
      expect(apply({ goal, targetRate: { amount: highest, unit: "percent" } }).rejections).toEqual([]);
      expect(apply({ goal, targetRate: { amount: tooHigh, unit: "percent" } }).rejections).toEqual([
        { field: "targetRatePctPerWeek", reason: "outOfRange" },
      ]);
    });

    it("rejects a rate of 0 on a cut", () => {
      expect(apply({ goal: "cut", targetRate: { amount: 0, unit: "percent" } }).rejections).toEqual([
        { field: "targetRatePctPerWeek", reason: "outOfRange" },
      ]);
    });

    it("keeps the rate at 0 when maintaining, whatever rate is given", () => {
      expect(apply({ goal: "maintain", targetRate: { amount: 1, unit: "lb" } })).toEqual({
        changes: { goal: "maintain", targetRatePctPerWeek: 0 },
        rejections: [],
      });
    });
  });

  describe("timezone and message times", () => {
    it("fills in the default summary time and check-in day with the timezone", () => {
      expect(apply({ timeZone: "America/Toronto" }).changes).toEqual({
        timeZone: "America/Toronto",
        eodSummaryTime: "21:00",
        checkinWeekday: "sunday",
      });
    });

    it("keeps a summary time and check-in day that were already chosen", () => {
      const profile: Profile = { eodSummaryTime: "20:00" };
      expect(apply({ timeZone: "Europe/London", checkinWeekday: "monday" }, profile).changes).toEqual({
        timeZone: "Europe/London",
        checkinWeekday: "monday",
      });
    });

    it("rejects an unknown timezone, without filling in the defaults", () => {
      expect(apply({ timeZone: "America/Springfield" })).toEqual({
        changes: {},
        rejections: [{ field: "timeZone", reason: "unknown" }],
      });
    });
  });
});

describe("missingProfileFields", () => {
  it("lists what setup asks for, in order, for an empty profile", () => {
    expect(missingProfileFields({})).toEqual([
      "sex",
      "birthDate",
      "heightCm",
      "weightLb",
      "activityLevel",
      "goal",
      "timeZone",
    ]);
  });

  it("is empty for a complete profile", () => {
    expect(missingProfileFields(COMPLETE_PROFILE)).toEqual([]);
  });
});

describe("nextSetupQuestion", () => {
  it("asks for all the stats first", () => {
    expect(nextSetupQuestion({})).toEqual({
      group: "stats",
      missing: ["sex", "birthDate", "heightCm", "weightLb"],
      wholeGroup: true,
    });
  });

  it("asks only for what's missing from a group", () => {
    expect(nextSetupQuestion({ sex: "male", weightLb: 182 })).toEqual({
      group: "stats",
      missing: ["birthDate", "heightCm"],
      wholeGroup: false,
    });
  });

  it("skips a group that was already answered", () => {
    const { timeZone: _, ...profile } = COMPLETE_PROFILE;
    expect(nextSetupQuestion(profile)).toEqual({ group: "city", missing: ["timeZone"], wholeGroup: true });
  });

  it("asks nothing when the profile is complete", () => {
    expect(nextSetupQuestion(COMPLETE_PROFILE)).toBeUndefined();
  });
});

const COMPLETE_PROFILE: Profile = {
  sex: "male",
  birthDate: "1992-03-14",
  heightCm: 180,
  weightLb: 182,
  activityLevel: "moderate",
  goal: "bulk",
  targetRatePctPerWeek: 0.25,
  timeZone: "America/Toronto",
  eodSummaryTime: "21:00",
  checkinWeekday: "sunday",
};

function apply(update: ProfileUpdate, profile: Profile = {}) {
  return applyProfileUpdate(profile, update, TODAY);
}
