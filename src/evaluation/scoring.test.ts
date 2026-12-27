import { describe, expect, it } from "vitest";
import type { FoodEntry } from "../model/foodEntry.js";
import type { ExpectedItem } from "./evaluationCases.js";
import { scoreCase, summarize, type CaseResult } from "./scoring.js";
import type { UsdaFood } from "./usdaFoods.js";

describe("scoreCase", () => {
  it("pairs each expected item with the entry whose name matches, in any order", () => {
    const [toast, egg] = [entry({ foodName: "Toast" }), entry({ foodName: "Boiled eggs" })];
    const score = scoreCase([item({ name: /egg/i }), item({ name: /toast/i })], [toast, egg], TODAY);
    expect(score.items.map((scored) => scored.entry)).toEqual([egg, toast]);
    expect(score.allItemsFound).toBe(true);
  });

  it("uses an entry for only one expected item", () => {
    const oatsWithMilk = entry({ foodName: "Oats with milk" });
    const score = scoreCase([item({ name: /oat/i }), item({ name: /milk/i })], [oatsWithMilk], TODAY);
    expect(score.allItemsFound).toBe(false);
  });

  it("finds every item when an entry matches more than one", () => {
    const [both, onlyButter] = [entry({ foodName: "Buttered toast" }), entry({ foodName: "Butter" })];
    const score = scoreCase([item({ name: /butter/i }), item({ name: /toast/i })], [both, onlyButter], TODAY);
    expect(score.items.map((scored) => scored.entry)).toEqual([onlyButter, both]);
  });

  it("keeps the items it did find when another is missing", () => {
    const egg = entry({ foodName: "Egg" });
    const score = scoreCase([item({ name: /toast/i }), item({ name: /egg/i })], [egg], TODAY);
    expect(score.items.map((scored) => scored.entry)).toEqual([undefined, egg]);
  });

  it("counts the calories of entries that weren't expected", () => {
    const score = scoreCase([item()], [entry(), entry({ foodName: "Butter" })], TODAY);
    expect(score.unexpected.map((unexpected) => unexpected.foodName)).toEqual(["Butter"]);
    expect(score.actual.calories).toBe(200);
    expect(score.calorieError).toBe(1);
  });

  it.each([
    [85, 0.15],
    [115, 0.15],
    [80, 0.2],
    [130, 0.3],
  ])("scores the calorie error of %i kcal against an expected 100 as %d", (grams, error) => {
    expect(scoreCase([item()], [entry({ grams })], TODAY).calorieError).toBeCloseTo(error);
  });

  it("ignores a difference of up to 10 kcal", () => {
    const coffee = item({ food: food(1), name: /coffee/i });
    const entryWith = (calories: number) => entry({ foodName: "Coffee", per100g: { ...EGG_PER_100G, calories } });
    expect(scoreCase([coffee], [entryWith(11)], TODAY).calorieError).toBe(0);
    expect(scoreCase([coffee], [entryWith(12)], TODAY).calorieError).toBe(11);
  });

  it.each([
    [90, 86],
    [116, 116],
    [140, 128],
  ])("scores an entry of %i kcal/100 g against the closest alternative, %i", (calories, closest) => {
    const tuna = item({ food: food(86), alternatives: [food(116), food(128)] });
    const score = scoreCase([tuna], [entry({ per100g: { ...EGG_PER_100G, calories } })], TODAY);
    expect(score.expected.calories).toBe(closest);
  });

  describe("log dates", () => {
    const coffees = [item({ day: "yesterday" }), item()];

    it("accepts entries on the expected days, in any order", () => {
      const score = scoreCase(coffees, [entry(), entry({ logDate: YESTERDAY })], TODAY);
      expect(score.logDatesCorrect).toBe(true);
    });

    it("rejects two entries on the same day", () => {
      expect(scoreCase(coffees, [entry(), entry()], TODAY).logDatesCorrect).toBe(false);
    });

    it("rejects a day with no entry, even when the other day is right", () => {
      expect(scoreCase(coffees, [entry()], TODAY).logDatesCorrect).toBe(false);
    });

    it("leaves a missing item on a day that has another entry to the items-found target", () => {
      const score = scoreCase([item(), item({ name: /toast/i })], [entry()], TODAY);
      expect(score).toMatchObject({ allItemsFound: false, logDatesCorrect: true });
    });
  });
});

describe("summarize", () => {
  it("passes when every target is met", () => {
    const summary = summarize([scored([entry()]), scored([entry()])]);
    expect(summary).toMatchObject({ itemsFound: 2, malformedToolCalls: 0, passed: true });
    expect(summary.calories.map(({ count }) => count)).toEqual([2, 2]);
  });

  it("allows 5% of answers to miss an item, but no more", () => {
    // Missing an item without changing the calories.
    const missed = scored([entry({ foodName: "Mystery" })]);
    const found = Array.from({ length: 18 }, () => scored([entry()]));
    expect(summarize([...found, scored([entry()]), missed]).passed).toBe(true);
    expect(summarize([...found, missed, missed]).passed).toBe(false);
  });

  it.each([
    { allowed: 5, tolerance: 15, inside: [85, 115], outside: [84, 116], met: [false, true] },
    { allowed: 1, tolerance: 20, inside: [80, 120], outside: [79, 121], met: [true, false] },
  ])("allows $allowed in 100 answers to be more than $tolerance% off, but no more", ({ allowed, inside, outside, met }) => {
    const summarizeWith = (missCount: number, grams: number) =>
      summarize(Array.from({ length: 100 }, (_, index) => scored([entry({ grams: index < missCount ? grams : 100 })])));
    for (const grams of inside) expect(summarizeWith(1, grams).passed).toBe(true);
    for (const grams of outside) {
      expect(summarizeWith(allowed, grams).passed).toBe(true);
      const summary = summarizeWith(allowed + 1, grams);
      expect(summary.calories.map((target) => target.met)).toEqual(met);
      expect(summary.passed).toBe(false);
    }
  });

  it("fails when any answer is logged on the wrong day", () => {
    const summary = summarize([scored([entry()]), scored([entry({ logDate: YESTERDAY })])]);
    expect(summary).toMatchObject({ logDatesCorrect: 1, passed: false });
    expect(summary.calories.every((target) => target.met)).toBe(true);
  });

  it("fails on a malformed tool call or a failed call, counting them apart", () => {
    const malformed: CaseResult = { type: "malformedToolCall", message: "bad input" };
    const failed: CaseResult = { type: "callFailed", message: "timed out" };
    expect(summarize([malformed, failed])).toMatchObject({
      total: 2,
      itemsFound: 0,
      malformedToolCalls: 1,
      failedCalls: 1,
      passed: false,
    });
  });

  it("averages how far per-100 g values and grams are from USDA, ignoring direction", () => {
    const high = entry({ per100g: { calories: 110, proteinG: 12, carbsG: 0, fatG: 0, alcoholG: 0 } });
    const low = entry({ grams: 80, per100g: { calories: 80, proteinG: 6, carbsG: 0, fatG: 0, alcoholG: 0 } });
    const { drift } = summarize([scored([high]), scored([low])]);
    expect(drift!.caloriesPercent).toBeCloseTo(15);
    expect(drift!.proteinG).toBeCloseTo(3);
    expect(drift!.gramsPercent).toBeCloseTo(10);
  });

  it("has no drift when nothing was found", () => {
    expect(summarize([scored([])]).drift).toBeUndefined();
  });

  it("leaves foods with almost no calories out of the drift", () => {
    const score = scoreCase([item({ food: food(1) })], [entry()], TODAY);
    expect(summarize([{ type: "scored", score }]).drift).toBeUndefined();
  });
});

const TODAY = "2026-12-21";
const YESTERDAY = "2026-12-20";

function scored(entries: FoodEntry[]): CaseResult {
  return { type: "scored", score: scoreCase([item()], entries, TODAY) };
}

function item(overrides: Partial<ExpectedItem> = {}): ExpectedItem {
  return { food: food(EGG_PER_100G.calories), grams: 100, name: /egg/i, ...overrides };
}

function food(calories: number): UsdaFood {
  return { fdcId: calories, description: "Egg", per100g: { ...EGG_PER_100G, calories } };
}

function entry(overrides: Partial<FoodEntry> = {}): FoodEntry {
  return {
    logDate: TODAY,
    mealType: "lunch",
    foodName: "Egg",
    quantity: 1,
    unit: "portion",
    grams: 100,
    gramsSource: "llm_estimate",
    per100g: EGG_PER_100G,
    assumptions: undefined,
    ...overrides,
  };
}

const EGG_PER_100G = { calories: 100, proteinG: 10, carbsG: 0, fatG: 0, alcoholG: 0 };
