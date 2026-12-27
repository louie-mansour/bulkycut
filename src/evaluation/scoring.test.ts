import { describe, expect, it } from "vitest";
import type { FoodEntry } from "../model/foodEntry.js";
import type { ExpectedItem } from "./evaluationCases.js";
import { scoreCase, summarize, type CaseResult } from "./scoring.js";

describe("scoreCase", () => {
  it("pairs each expected item with the entry whose name matches, in any order", () => {
    const [toast, egg] = [entry({ foodName: "Toast" }), entry({ foodName: "Boiled eggs" })];
    const score = scoreCase([item({ name: /egg/i }), item({ name: /toast/i })], [toast, egg]);
    expect(score.items.map((scored) => scored.entry)).toEqual([egg, toast]);
    expect(score.allItemsFound).toBe(true);
  });

  it("uses an entry for only one expected item", () => {
    const score = scoreCase([item({ name: /oat/i }), item({ name: /milk/i })], [entry({ foodName: "Oats with milk" })]);
    expect(score.allItemsFound).toBe(false);
  });

  it("finds every item when an entry matches more than one", () => {
    const [both, onlyButter] = [entry({ foodName: "Buttered toast" }), entry({ foodName: "Butter" })];
    const score = scoreCase([item({ name: /butter/i }), item({ name: /toast/i })], [both, onlyButter]);
    expect(score.items.map((scored) => scored.entry)).toEqual([onlyButter, both]);
  });

  it("keeps the items it did find when another is missing", () => {
    const egg = entry({ foodName: "Egg" });
    const score = scoreCase([item({ name: /toast/i }), item({ name: /egg/i })], [egg]);
    expect(score.items.map((scored) => scored.entry)).toEqual([undefined, egg]);
  });

  it("counts the calories of entries that weren't expected", () => {
    const score = scoreCase([item()], [entry(), entry({ foodName: "Butter" })]);
    expect(score.unexpected.map((unexpected) => unexpected.foodName)).toEqual(["Butter"]);
    expect(score.actual.calories).toBe(200);
    expect(score.caloriesWithinTolerance).toBe(false);
  });

  it.each([
    [85, true],
    [115, true],
    [84, false],
    [116, false],
  ])("scores %i kcal against an expected 100 as within tolerance: %s", (grams, within) => {
    expect(scoreCase([item()], [entry({ grams })]).caloriesWithinTolerance).toBe(within);
  });
});

describe("summarize", () => {
  it("passes when every target is met", () => {
    const summary = summarize([scored([entry()]), scored([entry()])]);
    expect(summary).toMatchObject({ itemsFound: 2, caloriesWithinTolerance: 2, malformedToolCalls: 0, passed: true });
  });

  it("allows 5% of messages to miss an item, but no more", () => {
    // Missing an item without changing the calories.
    const missed = scored([entry({ foodName: "Mystery" })]);
    const found = Array.from({ length: 18 }, () => scored([entry()]));
    expect(summarize([...found, scored([entry()]), missed]).passed).toBe(true);
    expect(summarize([...found, missed, missed]).passed).toBe(false);
  });

  it("fails when any message's calories are out of tolerance", () => {
    expect(summarize([scored([entry()]), scored([entry({ grams: 200 })])]).passed).toBe(false);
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
});

function scored(entries: FoodEntry[]): CaseResult {
  return { type: "scored", score: scoreCase([item()], entries) };
}

function item(overrides: Partial<ExpectedItem> = {}): ExpectedItem {
  return { food: { fdcId: 1, description: "Egg", per100g: EGG_PER_100G }, grams: 100, name: /egg/i, ...overrides };
}

function entry(overrides: Partial<FoodEntry> = {}): FoodEntry {
  return {
    logDate: "2026-12-21",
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
