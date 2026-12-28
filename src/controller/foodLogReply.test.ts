import { describe, expect, it } from "vitest";
import type { LoggedEntry } from "../service/messageService.js";
import { renderFoodLogReply } from "./foodLogReply.js";

const INDENT = "\u00a0\u00a0\u00a0";
const TODAY = "2026-12-21";

describe("renderFoodLogReply", () => {
  it("renders several meals, one for yesterday, with alcohol and a thousands separator (PRD §12.1)", () => {
    const proteinBar = entry({
      logDate: "2026-12-20",
      mealType: "snack",
      foodName: "Protein bar",
      quantity: 1,
      unit: "bar",
      grams: 60,
      calories: 210,
      proteinG: 20,
      carbsG: 22,
      fatG: 7,
    });
    const wrap = entry({
      mealType: "lunch",
      foodName: "Chicken wrap",
      quantity: 1,
      unit: "wrap",
      grams: 250,
      calories: 520,
      proteinG: 35,
      carbsG: 48,
      fatG: 20,
    });
    const beer = entry({
      mealType: "lunch",
      foodName: "Beer",
      quantity: 355,
      unit: "ml",
      grams: 356,
      calories: 154,
      proteinG: 2,
      carbsG: 13,
      fatG: 0,
      alcoholG: 14,
      assumptions: "Assumed a regular 5% lager.",
    });
    const earlierYesterday = { ...proteinBar, calories: 2430, proteinG: 152, carbsG: 279, fatG: 81 };
    const earlierToday = { ...wrap, calories: 328, proteinG: 32, carbsG: 37, fatG: 6 };

    const reply = renderFoodLogReply({
      logged: [proteinBar, wrap, beer],
      touchedDays: ["2026-12-20", TODAY],
      dayEntries: [earlierYesterday, earlierToday, proteinBar, wrap, beer],
      dayTargets: [
        { logDate: "2026-12-20", calories: 3100, proteinG: 146, carbsG: 473, fatG: 69 },
        { logDate: TODAY, calories: 1949.6, proteinG: 182, carbsG: 162, fatG: 63.7 },
      ],
      today: TODAY,
      agentText: "",
    });

    expect(reply).toBe(
      [
        "<b>🍎 Snack</b> · yesterday",
        "• Protein bar · 1 bar (60 g)",
        `${INDENT}210 kcal · P 20 · C 22 · F 7`,
        "",
        "<b>🥪 Lunch</b>",
        "• Chicken wrap · 1 wrap (250 g)",
        `${INDENT}520 kcal · P 35 · C 48 · F 20`,
        "• Beer · 355 ml (356 g)",
        `${INDENT}154 kcal · P 2 · C 13 · F 0 · A 14`,
        "",
        "<b>Yesterday:</b> 2,640 / 3,100 kcal · P 172 / 146 · C 301 / 473 · F 88 / 69",
        "<b>Today:</b> 1,002 / 1,950 kcal · P 69 / 182 · C 98 / 162 · F 26 / 64 · A 14",
        "",
        "<i>Assumed a regular 5% lager.</i>",
      ].join("\n"),
    );
  });

  it("shows totals alone for a day without targets", () => {
    const reply = renderFoodLogReply({
      logged: [entry({ logDate: "2026-12-20" }), entry()],
      touchedDays: ["2026-12-20", TODAY],
      dayEntries: [entry({ logDate: "2026-12-20" }), entry()],
      dayTargets: [{ logDate: TODAY, calories: 3100, proteinG: 146, carbsG: 473, fatG: 69 }],
      today: TODAY,
      agentText: "",
    });

    expect(reply).toContain("<b>Yesterday:</b> 205 kcal · P 4 · C 45 · F 0\n");
    expect(reply).toContain("<b>Today:</b> 205 / 3,100 kcal · P 4 / 146 · C 45 / 473 · F 0 / 69");
  });

  it("labels days before yesterday by weekday, day and month", () => {
    const reply = renderFoodLogReply({
      logged: [entry({ logDate: "2026-12-19" })],
      touchedDays: ["2026-12-19"],
      dayEntries: [entry({ logDate: "2026-12-19" })],
      dayTargets: [],
      today: TODAY,
      agentText: "",
    });

    expect(reply).toContain("<b>🍽️ Dinner</b> · Sat 19 Dec");
    expect(reply).toContain("<b>Sat 19 Dec:</b>");
  });

  it("rounds macros and grams, and drops trailing zeros from quantities", () => {
    const reply = renderFoodLogReply({
      logged: [entry({ quantity: 1.5, unit: "cups", grams: 240.4, calories: 99.6, proteinG: 3.4, carbsG: 20.5 })],
      touchedDays: [TODAY],
      dayEntries: [],
      dayTargets: [],
      today: TODAY,
      agentText: "",
    });

    expect(reply).toContain("• Rice · 1.5 cups (240 g)\n" + `${INDENT}100 kcal · P 3 · C 21 · F 0`);
  });

  it("HTML-escapes food names, units, assumptions and the agent's text, which goes last", () => {
    const reply = renderFoodLogReply({
      logged: [entry({ foodName: "Mac & cheese", unit: "<bowl>", assumptions: "Assumed <1 cup." })],
      touchedDays: [TODAY],
      dayEntries: [],
      dayTargets: [],
      today: TODAY,
      agentText: "Nice & hearty <3",
    });

    expect(reply).toContain("• Mac &amp; cheese · 1 &lt;bowl&gt;");
    expect(reply).toContain("<i>Assumed &lt;1 cup.</i>");
    expect(reply.endsWith("\n\nNice &amp; hearty &lt;3")).toBe(true);
  });
});

function entry(overrides: Partial<LoggedEntry> = {}): LoggedEntry {
  return {
    logDate: TODAY,
    mealType: "dinner",
    foodName: "Rice",
    quantity: 1,
    unit: "cup",
    grams: 158,
    assumptions: undefined,
    calories: 205,
    proteinG: 4,
    carbsG: 45,
    fatG: 0,
    alcoholG: 0,
    ...overrides,
  };
}
