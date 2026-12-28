import { describe, expect, it } from "vitest";
import type { WeighInLog } from "../service/messageService.js";
import { renderWeighInReply } from "./weighInReply.js";

describe("renderWeighInReply", () => {
  it("shows the trend, its change since last week and that the user is on pace", () => {
    expect(render({ changeSinceLastWeekLb: 0.4, ratePctPerWeek: 0.3 }, 0.25)).toBe(
      "⚖️ 182.4 lb (82.7 kg) · trend 181.6 (+0.4 vs. last week) · target +0.5/wk ✅ on pace",
    );
  });

  it("shows the actual rate when it's off pace", () => {
    expect(render({ changeSinceLastWeekLb: -0.5, ratePctPerWeek: -0.3 }, -0.75)).toBe(
      "⚖️ 182.4 lb (82.7 kg) · trend 181.6 (−0.5 vs. last week) · target −1.4/wk ⚠️ off pace at −0.5/wk",
    );
  });

  it("says when it's too early to tell, and leaves out an unknown change", () => {
    expect(render({ changeSinceLastWeekLb: undefined, ratePctPerWeek: undefined }, 0.25)).toBe(
      "⚖️ 182.4 lb (82.7 kg) · trend 181.6 · target +0.5/wk ⏳ too early to tell your pace",
    );
  });

  it("gives no sign to a change that rounds to zero", () => {
    expect(render({ changeSinceLastWeekLb: -0.04, ratePctPerWeek: 0 }, 0)).toBe(
      "⚖️ 182.4 lb (82.7 kg) · trend 181.6 (±0 vs. last week) · target ±0/wk ✅ on pace",
    );
  });
});

function render(trend: Omit<NonNullable<WeighInLog["trend"]>, "weightLb">, targetRatePctPerWeek: number): string {
  return renderWeighInReply({
    weightLb: 182.4,
    trend: { weightLb: 181.6, ...trend },
    targetRatePctPerWeek,
    agentText: "",
  });
}
