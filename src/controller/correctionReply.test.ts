import { describe, expect, it } from "vitest";
import type { CorrectionLog, LoggedEntry } from "../service/messageService.js";
import { renderCorrectionReply } from "./correctionReply.js";

const TODAY = "2026-12-21";
const YESTERDAY = "2026-12-20";

describe("renderCorrectionReply", () => {
  it("renders one edit with the day's calories on one line (PRD §12.3)", () => {
    const after = toast({ quantity: 3, grams: 96, calories: 249 });
    const reply = render({
      edited: [{ before: toast(), after }],
      touchedDays: [TODAY],
      dayEntries: [after, toast({ foodName: "Eggs", calories: 162 })],
      dayTargets: [{ logDate: TODAY, calories: 3100, proteinG: 146, carbsG: 473, fatG: 69 }],
    });
    expect(reply).toBe("✏️ Toast updated to 3 slices (96 g): 249 kcal. Today: 411 / 3,100 kcal");
  });

  it("renders one removal", () => {
    const reply = render({ deleted: [toast({ foodName: "Shrimp", calories: 120 })], touchedDays: [TODAY] });
    expect(reply).toBe("🗑️ Shrimp removed (120 kcal). Today: 0 kcal");
  });

  it("puts several corrections on their own lines, with a total for each day", () => {
    const reply = render({
      deleted: [toast(), toast({ foodName: "Eggs", calories: 140, logDate: YESTERDAY })],
      touchedDays: [YESTERDAY, TODAY],
    });
    expect(reply).toBe(
      "🗑️ Toast removed (166 kcal)\n🗑️ Eggs removed (140 kcal)\n\nYesterday: 0 kcal\nToday: 0 kcal",
    );
  });

  it.each<[string, Partial<LoggedEntry>, string]>([
    ["food", { foodName: "Bagel", calories: 250 }, "✏️ Toast updated to Bagel, 2 slices (64 g): 250 kcal"],
    ["meal", { mealType: "lunch" }, "✏️ Toast moved to lunch: 166 kcal"],
    ["day", { logDate: YESTERDAY }, "✏️ Toast moved to breakfast yesterday: 166 kcal"],
    ["earlier day", { logDate: "2026-12-19" }, "✏️ Toast moved to breakfast on Sat 19 Dec: 166 kcal"],
    [
      "portion and meal",
      { quantity: 1, unit: "slice", grams: 32, calories: 83, mealType: "lunch" },
      "✏️ Toast updated to 1 slice (32 g) and moved to lunch: 83 kcal",
    ],
  ])("says what changed for a new %s", (_, changes, expected) => {
    const reply = render({ edited: [{ before: toast(), after: toast(changes) }], touchedDays: [TODAY] });
    expect(reply).toBe(`${expected}. Today: 0 kcal`);
  });

  it("shows an assumption only when the edit made it", () => {
    const before = toast({ assumptions: "Assumed white bread." });
    expect(render({ edited: [{ before, after: before }], touchedDays: [TODAY] })).not.toContain("Assumed");
    const after = toast({ assumptions: "Assumed a <large> loaf." });
    expect(render({ edited: [{ before, after }], touchedDays: [TODAY] })).toContain(
      "\n\n<i>Assumed a &lt;large&gt; loaf.</i>",
    );
  });

  it("asks which entry was meant when several fit", () => {
    const reply = render({
      unresolved: [
        {
          reason: "ambiguous",
          description: { logDate: YESTERDAY, foodName: "mac & cheese" },
          candidates: [
            { ...toast({ foodName: "Mac & cheese", unit: "bowls" }), id: 1 },
            { ...toast({ foodName: "Mac & cheese", quantity: 80, unit: "g", grams: 80, mealType: "dinner" }), id: 2 },
          ],
        },
      ],
    });
    expect(reply).toBe(
      [
        'More than one entry fits "mac &amp; cheese" yesterday. Which one did you mean?',
        "• Mac &amp; cheese · 2 bowls (64 g) · breakfast",
        "• Mac &amp; cheese · 80 g · dinner",
      ].join("\n"),
    );
  });

  it("lists the day's entries when none fits", () => {
    const reply = render({
      unresolved: [
        {
          reason: "notFound",
          description: { logDate: YESTERDAY, mealType: "lunch", foodName: "shrimp" },
          candidates: [{ ...toast(), id: 1 }],
        },
      ],
    });
    expect(reply).toBe(
      'I couldn\'t find "shrimp" at lunch yesterday. Which one did you mean?\n• Toast · 2 slices (64 g) · breakfast',
    );
  });

  it("says so when the day has no entries, or an entry is already gone", () => {
    const description = { logDate: TODAY, foodName: "shrimp" };
    expect(render({ unresolved: [{ reason: "notFound", description, candidates: [] }] })).toBe(
      "There's nothing logged today, so I didn't change anything there.",
    );
    expect(render({ unresolved: [{ reason: "notFound", description: undefined, candidates: [] }] })).toBe(
      "I couldn't find that entry. It may already be removed.",
    );
  });

  it("puts a question and the agent's text after what was corrected", () => {
    const reply = render({
      deleted: [toast()],
      touchedDays: [TODAY],
      unresolved: [{ reason: "notFound", description: undefined, candidates: [] }],
      agentText: "Send the <rest> again.",
    });
    expect(reply).toBe(
      "🗑️ Toast removed (166 kcal). Today: 0 kcal\n\nI couldn't find that entry. It may already be removed.\n\nSend the &lt;rest&gt; again.",
    );
  });
});

function render(overrides: Partial<CorrectionLog>): string {
  return renderCorrectionReply({
    edited: [],
    deleted: [],
    unresolved: [],
    touchedDays: [],
    dayEntries: [],
    dayTargets: [],
    today: TODAY,
    agentText: "",
    ...overrides,
  });
}

function toast(overrides: Partial<LoggedEntry> = {}): LoggedEntry {
  return {
    logDate: TODAY,
    mealType: "breakfast",
    foodName: "Toast",
    quantity: 2,
    unit: "slices",
    grams: 64,
    assumptions: undefined,
    calories: 166,
    proteinG: 8,
    carbsG: 28,
    fatG: 2,
    alcoholG: 0,
    ...overrides,
  };
}
