import { describe, expect, it } from "vitest";
import type { Profile } from "./profile.js";
import { bmr, calculateTargets, remainingTargets, tdee } from "./targets.js";

const TODAY = "2026-12-28";

const MAN = {
  sex: "male",
  birthDate: "1992-03-14",
  heightCm: 180,
  weightLb: 182,
  activityLevel: "moderate",
} as const;

const WOMAN = {
  sex: "female",
  birthDate: "1990-06-01",
  heightCm: 165,
  weightLb: 150,
  activityLevel: "light",
} as const;

describe("bmr", () => {
  it("follows Mifflin–St Jeor for a man", () => {
    // 82.55 kg, 34 years: 825.5 + 1125 − 170 + 5
    expect(bmr(MAN, TODAY)).toBeCloseTo(1785.5, 1);
  });

  it("follows Mifflin–St Jeor for a woman", () => {
    // 68.04 kg, 36 years: 680.4 + 1031.25 − 180 − 161
    expect(bmr(WOMAN, TODAY)).toBeCloseTo(1370.6, 1);
  });

  it("drops by 5 kcal on a birthday", () => {
    const dayBefore = bmr({ ...MAN, birthDate: "1992-12-29" }, TODAY);
    const birthday = bmr({ ...MAN, birthDate: "1992-12-28" }, TODAY);
    expect(dayBefore - birthday).toBeCloseTo(5);
  });
});

describe("tdee", () => {
  it.each([
    ["sedentary", 1.2],
    ["light", 1.375],
    ["moderate", 1.55],
    ["very_active", 1.725],
  ] as const)("multiplies the BMR of someone %s by %d", (activityLevel, factor) => {
    expect(tdee({ ...MAN, activityLevel }, TODAY)).toBeCloseTo(bmr(MAN, TODAY) * factor);
  });
});

describe("calculateTargets", () => {
  it("adds the calories for the weekly gain on a bulk", () => {
    // 0.25% of 182 lb is 0.455 lb a week, which takes 227.5 kcal a day.
    expect(targets({ ...MAN, goal: "bulk", targetRatePctPerWeek: 0.25 }).calories).toBeCloseTo(2767.6 + 227.5, 1);
  });

  it("takes off the calories for the weekly loss on a cut", () => {
    // 0.75% of 150 lb is 1.125 lb a week, which takes 562.5 kcal a day.
    expect(targets({ ...WOMAN, goal: "cut", targetRatePctPerWeek: -0.75 }).calories).toBeCloseTo(1884.6 - 562.5, 1);
  });

  it("matches the TDEE when maintaining", () => {
    const { calories } = targets({ ...MAN, goal: "maintain", targetRatePctPerWeek: 0 });
    expect(calories).toBeCloseTo(tdee(MAN, TODAY));
  });

  it.each([
    ["cut", -0.75, 182],
    ["bulk", 0.25, 145.6],
    ["maintain", 0, 145.6],
  ] as const)("sets protein by body weight on a %s", (goal, targetRatePctPerWeek, proteinG) => {
    expect(targets({ ...MAN, goal, targetRatePctPerWeek }).proteinG).toBeCloseTo(proteinG);
  });

  it("sets fat at 0.35 g per lb", () => {
    expect(targets({ ...WOMAN, goal: "cut", targetRatePctPerWeek: -0.75 }).fatG).toBeCloseTo(52.5);
  });

  it("raises fat to 20% of calories when body weight gives less", () => {
    // 0.35 g per lb would be 63.7 g; 20% of 2,995 kcal is 66.6 g.
    expect(targets({ ...MAN, goal: "bulk", targetRatePctPerWeek: 0.25 }).fatG).toBeCloseTo(66.6, 1);
  });

  it("fills the remaining calories with carbs", () => {
    // (1322.1 − 4 × 150 − 9 × 52.5) ÷ 4
    expect(targets({ ...WOMAN, goal: "cut", targetRatePctPerWeek: -0.75 }).carbsG).toBeCloseTo(62.4, 1);
  });

  it("never sets carbs below 0 when protein and fat already use up the calories", () => {
    const { carbsG } = targets({ ...WOMAN, weightLb: 300, goal: "cut", targetRatePctPerWeek: -0.75 });
    expect(carbsG).toBe(0);
  });

  it.each(["sex", "birthDate", "heightCm", "weightLb", "activityLevel", "goal", "targetRatePctPerWeek"] as const)(
    "gives none without %s",
    (field) => {
      const profile: Profile = { ...MAN, goal: "bulk", targetRatePctPerWeek: 0.25 };
      expect(calculateTargets({ ...profile, [field]: undefined }, TODAY)).toBeUndefined();
    },
  );
});

describe("remainingTargets", () => {
  it("subtracts the rounded values, going negative over target", () => {
    expect(
      remainingTargets(
        { calories: 2000.4, proteinG: 150, carbsG: 200, fatG: 60 },
        // 2000.4 − 500.6 would round to 1500, but the reply shows 2000 and 501.
        { calories: 500.6, proteinG: 172, carbsG: 200, fatG: 10 },
      ),
    ).toEqual({ calories: 1499, proteinG: -22, carbsG: 0, fatG: 50 });
  });
});

function targets(profile: Profile) {
  return calculateTargets(profile, TODAY)!;
}
