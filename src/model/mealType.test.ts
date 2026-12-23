import { describe, expect, it } from "vitest";
import { mealTypeAt } from "./mealType.js";

function at(time: string): Date {
  return new Date(`2026-12-21T${time}Z`);
}

describe("mealTypeAt", () => {
  it("is breakfast from 3:00 am until 11:00 am", () => {
    expect(mealTypeAt(at("03:00:00"), "UTC")).toBe("breakfast");
    expect(mealTypeAt(at("10:59:59"), "UTC")).toBe("breakfast");
  });

  it("is lunch from 11:00 am until 3:00 pm", () => {
    expect(mealTypeAt(at("11:00:00"), "UTC")).toBe("lunch");
    expect(mealTypeAt(at("14:59:59"), "UTC")).toBe("lunch");
  });

  it("is a snack in the afternoon, from 3:00 pm until 5:00 pm", () => {
    expect(mealTypeAt(at("15:00:00"), "UTC")).toBe("snack");
    expect(mealTypeAt(at("16:59:59"), "UTC")).toBe("snack");
  });

  it("is dinner from 5:00 pm until 10:00 pm", () => {
    expect(mealTypeAt(at("17:00:00"), "UTC")).toBe("dinner");
    expect(mealTypeAt(at("21:59:59"), "UTC")).toBe("dinner");
  });

  it("is a snack late at night, from 10:00 pm until 3:00 am", () => {
    expect(mealTypeAt(at("22:00:00"), "UTC")).toBe("snack");
    expect(mealTypeAt(at("00:00:00"), "UTC")).toBe("snack");
    expect(mealTypeAt(at("02:59:59"), "UTC")).toBe("snack");
  });

  it("uses local time in the given timezone, not UTC", () => {
    // 13:00 UTC is 08:00 in Toronto (EST, UTC−5).
    expect(mealTypeAt(at("13:00:00"), "UTC")).toBe("lunch");
    expect(mealTypeAt(at("13:00:00"), "America/Toronto")).toBe("breakfast");
  });
});
