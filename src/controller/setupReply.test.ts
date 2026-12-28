import { describe, expect, it } from "vitest";
import { nextSetupQuestion, type Profile } from "../model/profile.js";
import type { ProfileSave } from "../service/messageService.js";
import { renderProfileReply, renderSetupReminder, renderSetupStartedReply } from "./setupReply.js";

describe("renderSetupStartedReply", () => {
  it("introduces the bot to a new user and asks for the first group", () => {
    expect(started({})).toBe(
      `👋 I'm Bulky-Cut. Tell me what you eat, by voice or text, and I'll log it.

To work out your targets, I need a few details. What are your:
• sex (male or female, for the calorie formula)
• date of birth
• height
• current weight`,
    );
  });

  it("resumes with what's missing", () => {
    expect(started({ sex: "male", heightCm: 180 })).toBe(
      `👋 Welcome back. Let's finish your setup.

I still need your date of birth and current weight.`,
    );
  });

  it("shows the profile when it's complete", () => {
    expect(started(COMPLETE_PROFILE)).toBe(`👋 You're already set up.\n\n${RECAP}`);
  });
});

describe("renderProfileReply", () => {
  it("shows the saved stats in both units and asks for the goal group", () => {
    const changes: Profile = { sex: "male", birthDate: "1992-03-14", heightCm: 180, weightLb: 182 };
    expect(updated({ changes })).toBe(
      `✅ Saved: male · born 14 Mar 1992 · 180 cm (5'11") · 182 lb (82.6 kg)

Next:
• How active are you: sedentary (little exercise), light (1–3 days a week), moderate (3–5) or very active (6–7)?
• What's your goal: bulk, cut or maintain?
I'll aim for +0.25% of your weight a week on a bulk or −0.75% on a cut, unless you give me another rate.`,
    );
  });

  it("shows the goal with its rate and asks for the city", () => {
    const { activityLevel, goal, targetRatePctPerWeek, sex, birthDate, heightCm, weightLb } = COMPLETE_PROFILE;
    const changes: Profile = { activityLevel, goal, targetRatePctPerWeek };
    expect(updated({ changes, before: { sex, birthDate, heightCm, weightLb } })).toBe(
      `✅ Saved: moderately active · bulk at +0.25% a week (about 0.5 lb)

Last one: which city are you in? I need it for your timezone.
I'll send a daily summary at 21:00 and a weekly check-in on Sundays, unless you'd like other times.`,
    );
  });

  it("offers the summary time and check-in day the user already chose", () => {
    const { timeZone: _, ...before } = COMPLETE_PROFILE;
    expect(updated({ changes: { eodSummaryTime: "20:30", checkinWeekday: "monday" }, before })).toContain(
      "I'll send a daily summary at 20:30 and a weekly check-in on Mondays, unless",
    );
  });

  it("asks only for the goal when the activity level is known", () => {
    const { goal: _, activityLevel: __, targetRatePctPerWeek: ___, ...before } = COMPLETE_PROFILE;
    expect(updated({ changes: { activityLevel: "light" }, before })).toBe(
      `✅ Saved: lightly active

I still need to know:
• What's your goal: bulk, cut or maintain?
I'll aim for +0.25% of your weight a week on a bulk or −0.75% on a cut, unless you give me another rate.`,
    );
  });

  it("shows the whole profile when setup is complete", () => {
    const { timeZone, ...before } = COMPLETE_PROFILE;
    expect(updated({ changes: { timeZone }, before, completedSetup: true })).toBe(`🎉 You're all set.\n\n${RECAP}`);
  });

  it("shows only what was saved for a change after setup", () => {
    expect(updated({ changes: { goal: "cut", targetRatePctPerWeek: -0.75 }, before: COMPLETE_PROFILE })).toBe(
      "✅ Saved: cut at −0.75% a week (about 1.4 lb)",
    );
    expect(updated({ changes: { goal: "maintain", targetRatePctPerWeek: 0 }, before: COMPLETE_PROFILE })).toBe(
      "✅ Saved: maintain",
    );
  });

  it("shows the new and old targets after what was saved", () => {
    const targetChange = {
      oldTargets: { calories: 2995.1, proteinG: 145.6, carbsG: 453.4, fatG: 66.6 },
      newTargets: { calories: 2267.6, proteinG: 182, carbsG: 241.6, fatG: 63.7 },
    };
    const changes: Profile = { goal: "cut", targetRatePctPerWeek: -0.549 };
    expect(updated({ changes, before: COMPLETE_PROFILE, targetChange })).toBe(
      `✅ Saved: cut at −0.55% a week (about 1 lb)

🎯 <b>New targets:</b> 2,268 kcal · P 182 · C 242 · F 64
<b>Old targets:</b> 2,995 kcal · P 146 · C 453 · F 67`,
    );
  });

  it("says why a value wasn't saved, and asks for it again", () => {
    expect(updated({ changes: { sex: "male" }, rejections: [{ field: "heightCm", reason: "outOfRange" }] })).toBe(
      `✅ Saved: male

⚠️ I didn't save your height: it should be between 120 and 230 cm.

I still need your date of birth, height and current weight.`,
    );
  });

  it.each<[ProfileSave["rejections"][number], string]>([
    [{ field: "birthDate", reason: "outOfRange" }, "your date of birth: you should be between 18 and 100 years old."],
    [
      { field: "weightLb", reason: "outOfRange" },
      "your current weight: it should be between 70 and 700 lb (32 and 318 kg).",
    ],
    [
      { field: "targetRatePctPerWeek", reason: "outOfRange" },
      "your target rate: on a bulk it should be above 0 and at most 1% of your weight a week.",
    ],
    [{ field: "targetRatePctPerWeek", reason: "needsGoal" }, "your target rate: I need to know your goal first."],
    [
      { field: "targetRatePctPerWeek", reason: "needsWeight" },
      "your target rate: I need your current weight to work it out. You can also give it as a percentage.",
    ],
    [{ field: "timeZone", reason: "unknown" }, "your city: I couldn't find its timezone. Try the nearest big city."],
  ])("explains the rejection %o", (rejection, explanation) => {
    expect(updated({ rejections: [rejection], before: COMPLETE_PROFILE })).toBe(`⚠️ I didn't save ${explanation}`);
  });

  it("puts the agent's text, HTML-escaped, before the next question", () => {
    expect(updated({ changes: { sex: "male" }, agentText: "Which is the <month>?" })).toBe(
      `✅ Saved: male

Which is the &lt;month&gt;?

I still need your date of birth, height and current weight.`,
    );
  });
});

describe("renderSetupReminder", () => {
  it("names what's missing", () => {
    expect(renderSetupReminder(["activityLevel", "goal"])).toBe(
      "Setup isn't finished: I still need your activity level and goal. Send /start to continue.",
    );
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

const RECAP = `• Sex: male
• Date of birth: 14 Mar 1992
• Height: 180 cm (5'11")
• Weight: 182 lb (82.6 kg)
• Activity: moderately active
• Goal: bulk at +0.25% a week (about 0.5 lb)
• Timezone: America/Toronto
• Daily summary: 21:00
• Weekly check-in: Sunday

To change anything, just tell me.`;

function started(profile: Profile): string {
  return renderSetupStartedReply(profile, nextSetupQuestion(profile));
}

function updated({
  changes = {},
  before = {},
  ...overrides
}: Partial<ProfileSave> & { before?: Profile }): string {
  const profile = { ...before, ...changes };
  return renderProfileReply({
    changes,
    rejections: [],
    profile,
    question: nextSetupQuestion(profile),
    completedSetup: false,
    agentText: "",
    ...overrides,
  });
}
