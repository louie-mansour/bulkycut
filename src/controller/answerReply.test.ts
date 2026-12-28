import { describe, expect, it } from "vitest";
import type { DaySummary, LoggedEntry, Summary, WeekSummary, WeightSummary } from "../service/messageService.js";
import { renderAnswerReply } from "./answerReply.js";

const TODAY = "2026-12-21";
const YESTERDAY = "2026-12-20";
const TARGETS = { calories: 2995.1, proteinG: 145.6, carbsG: 453.4, fatG: 66.6 };

describe("renderAnswerReply", () => {
  describe("a day's totals", () => {
    it("shows today's totals and what's left", () => {
      expect(render(day())).toBe(
        "<b>Today:</b> 1,002 / 2,995 kcal · P 69 / 146 · C 98 / 453 · F 26 / 67\n" +
          "<b>Left:</b> 1,993 kcal · P 77 · C 355 · F 41",
      );
    });

    it("says what's over target", () => {
      expect(render(day({ entries: [entry({ calories: 3100, proteinG: 172 })] }))).toContain(
        "<b>Left:</b> 105 kcal over · P 26 over · C 355 · F 41",
      );
    });

    it("starts with the nutrient the question is about", () => {
      expect(render(day({ nutrient: "protein" }))).toBe(
        "<b>Protein left today:</b> 77 g\n" +
          "<b>Today:</b> 1,002 / 2,995 kcal · P 69 / 146 · C 98 / 453 · F 26 / 67",
      );
      expect(render(day({ nutrient: "calories", entries: [entry({ calories: 3100 })] }))).toContain(
        "<b>Calories today:</b> 105 kcal over target\n",
      );
    });

    it("shows an earlier day without anything left", () => {
      const reply = render(day({ logDate: YESTERDAY, nutrient: "protein" }));
      expect(reply).toContain("<b>Protein yesterday:</b> 69 / 146 g\n<b>Yesterday:</b> 1,002 / 2,995 kcal");
      expect(reply).not.toContain("left");
    });

    it("shows the full targets as left before anything is logged today", () => {
      expect(render(day({ entries: [] }))).toBe(
        "Nothing logged yet today.\n<b>Left:</b> 2,995 kcal · P 146 · C 453 · F 67",
      );
    });

    it("says what setup still needs when there are no targets yet", () => {
      expect(render(day({ targets: undefined, missingProfileFields: ["goal"] }))).toBe(
        "<b>Today:</b> 1,002 kcal · P 69 · C 98 · F 26\n\n" +
          "Setup isn't finished: I still need your goal. Send /start to continue.",
      );
    });
  });

  describe("a day's foods", () => {
    it("lists them by meal, with the day's totals", () => {
      const entries = [
        entry({ logDate: YESTERDAY, mealType: "dinner", foodName: "Mac & cheese" }),
        entry({ logDate: YESTERDAY, mealType: "breakfast", foodName: "Oatmeal" }),
      ];
      const reply = render(day({ topic: "day_foods", logDate: YESTERDAY, entries }));
      expect(reply).toMatch(/^<b>🍳 Breakfast<\/b> · yesterday\n• Oatmeal · 1 bowl \(250 g\)\n/);
      expect(reply).toContain("<b>🍽️ Dinner</b> · yesterday\n• Mac &amp; cheese · 1 bowl (250 g)\n");
      expect(reply).toMatch(/<b>Yesterday:<\/b> 2,004 \/ 2,995 kcal · .*$/);
    });

    it("says when nothing was logged", () => {
      expect(render(day({ topic: "day_foods", logDate: "2026-12-19", entries: [] }))).toBe(
        "Nothing logged on Sat 19 Dec.",
      );
    });
  });

  describe("the last 7 days", () => {
    it("shows each day's calories and protein, and the average", () => {
      expect(render(week())).toBe(
        [
          "<b>Last 7 days</b>",
          "Sat 19 Dec: nothing logged",
          "Yesterday: 1,002 / 2,995 kcal · P 69 / 146",
          "Today: 1,002 kcal · P 69",
          "",
          "<b>Daily average:</b> 1,002 kcal · P 69 · C 98 · F 26",
          "<i>Over 1 logged day, not counting today.</i>",
        ].join("\n"),
      );
    });

    it("shows only the nutrient the question is about", () => {
      expect(render(week({ nutrient: "fat" }))).toBe(
        [
          "<b>Fat, last 7 days</b>",
          "Sat 19 Dec: nothing logged",
          "Yesterday: 26 / 67 g",
          "Today: 26 g",
          "",
          "<b>Daily average:</b> 26 g",
          "<i>Over 1 logged day, not counting today.</i>",
        ].join("\n"),
      );
    });

    it("says when nothing was logged", () => {
      const days = [{ logDate: TODAY, total: undefined, targets: TARGETS }];
      expect(render(week({ days, average: undefined }))).toBe("Nothing logged in the last 7 days.");
    });
  });

  describe("the weight trend", () => {
    it("shows the last weigh-in, its day, the trend and the pace", () => {
      expect(render(weight())).toBe(
        "⚖️ Last weigh-in yesterday: 182.4 lb (82.7 kg) · trend 181.6 (+0.4 vs. last week) · target +0.5/wk ✅ on pace",
      );
    });

    it("says when there are no weigh-ins", () => {
      expect(render(weight({ latestWeighIn: undefined, trend: undefined }))).toMatch(/^No weigh-ins yet\./);
    });
  });

  it("ends with the agent's text", () => {
    expect(render(weight(), "Send the rest <again>.")).toMatch(/on pace\n\nSend the rest &lt;again&gt;\.$/);
  });
});

function render(summary: Summary, agentText = ""): string {
  return renderAnswerReply({
    request: { topic: summary.topic, logDate: TODAY, nutrient: "all" },
    summary,
    today: TODAY,
    agentText,
  });
}

function day(overrides: Partial<DaySummary> = {}): DaySummary {
  return {
    topic: "day_totals",
    logDate: TODAY,
    nutrient: "all",
    entries: [entry()],
    targets: TARGETS,
    missingProfileFields: [],
    ...overrides,
  };
}

function week(overrides: Partial<WeekSummary> = {}): WeekSummary {
  return {
    topic: "last_7_days",
    nutrient: "all",
    days: [
      { logDate: "2026-12-19", total: undefined, targets: TARGETS },
      { logDate: YESTERDAY, total: entry(), targets: TARGETS },
      { logDate: TODAY, total: entry(), targets: undefined },
    ],
    average: { dayCount: 1, nutrition: entry() },
    ...overrides,
  };
}

function weight(overrides: Partial<WeightSummary> = {}): WeightSummary {
  return {
    topic: "weight_trend",
    latestWeighIn: { logDate: YESTERDAY, weightLb: 182.4 },
    trend: { weightLb: 181.6, changeSinceLastWeekLb: 0.4, ratePctPerWeek: 0.3 },
    targetRatePctPerWeek: 0.25,
    ...overrides,
  };
}

function entry(overrides: Partial<LoggedEntry> = {}): LoggedEntry {
  return {
    logDate: TODAY,
    mealType: "lunch",
    foodName: "Pasta",
    quantity: 1,
    unit: "bowl",
    grams: 250,
    assumptions: undefined,
    calories: 1002,
    proteinG: 69,
    carbsG: 98,
    fatG: 26,
    alcoholG: 0,
    ...overrides,
  };
}
