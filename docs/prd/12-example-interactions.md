# 12. Example interactions

## 12.1 Food-log replies (settled in the M1 design review, 2026-12-21; undo dropped 2026-12-23)

**How a reply is built: one AI call.** The agent's single response holds its tool call (`log_food_entries`) and, optionally, a short text. Code runs the tool, renders the reply from the rows it just saved, adds the agent's text, and sends it. The tool result is not sent back to Claude for a second turn. Every tool works this way, `get_summary` included: the agent picks what to show, and code renders the answer, so no number in it comes from the AI (§12.3).

**Rules**
- **Parse mode:** Telegram HTML (`<b>`, `<i>`). Food names and agent text are HTML-escaped.
- **Groups:** one group per meal and day, in the order the items appear in the tool call. The header is the meal's emoji and name in bold: 🍳 Breakfast, 🥪 Lunch, 🍽️ Dinner, 🍎 Snack. For an entry not logged for today, the day is appended: `· yesterday`, or for older days `· Sat 19 Dec`.
- **Items:** two lines each, so nothing wraps on a phone.
  - Line 1: `• <food_name> · <quantity> <unit> (<grams> g)`. The grams in parentheses are left out when the unit is already `g`.
  - Line 2, indented: `<kcal> kcal · P <protein> · C <carbs> · F <fat>`, followed by `· A <alcohol>` only when the item has alcohol. If Telegram strips plain leading spaces, indent with non-breaking spaces.
- **Food names:** natural and short, in sentence case, as the agent names them (`Whole-wheat toast`, `Cottage cheese 2%`), not in USDA style.
- **Numbers:** calories and grams are whole numbers; calories of 1,000 or more get a thousands separator. Quantities are shown as given, with trailing zeros dropped (`1.5 cups`, `2 slices`). The unit is stored in the form that reads right with its quantity (`slices`, not `slice`).
- **Totals:** one line per day the message touched, oldest first, labelled in bold `Today:`, `Yesterday:` or `Sat 19 Dec:`. They have the same layout as line 2, with `/ target` after each number except alcohol. The targets are the ones in effect on that day; a day from before the first targets shows its totals alone (`Today: 328 kcal · P 32 · C 37 · F 6`), as does every day until setup is finished. Alcohol appears in a totals line only when that day has some.
- **Assumptions:** after the totals, one italic line per entry that has one, as the agent wrote it (`Assumed whole-wheat bread.`, `Assumed cooked weight.`).
- **Agent text:** last, after a blank line, as the agent wrote it.
- **Voice:** from M2, a reply to a voice note starts with `🎤 "<transcript>"` and a blank line (FR-3).

**Food log**
> *"This morning I had 2 slices of toast and 200 grams of cottage cheese"*
```
🍳 Breakfast
• Whole-wheat toast · 2 slices (64 g)
   166 kcal · P 8 · C 28 · F 2
• Cottage cheese 2% · 200 g
   162 kcal · P 24 · C 9 · F 4

Today: 328 / 2,995 kcal · P 32 / 146 · C 37 / 453 · F 6 / 67

Assumed whole-wheat bread.
```

**Several meals, one for an earlier day, with alcohol**
> *"Yesterday I forgot a protein bar, and for lunch today I had a chicken wrap and a beer"*
```
🍎 Snack · yesterday
• Protein bar · 1 bar (60 g)
   210 kcal · P 20 · C 22 · F 7

🥪 Lunch
• Chicken wrap · 1 wrap (250 g)
   520 kcal · P 35 · C 48 · F 20
• Beer · 355 ml (356 g)
   154 kcal · P 2 · C 13 · F 0 · A 14

Yesterday: 2,640 / 2,995 kcal · P 172 / 146 · C 301 / 453 · F 88 / 67
Today: 1,002 / 2,995 kcal · P 69 / 146 · C 98 / 453 · F 26 / 67 · A 14

Assumed a regular 5% lager.
```

**Follow-up question** (an estimate is impossible, so nothing is logged and the reply is the agent's text alone)
> *"I had some of that"*
```
How much did you have? A rough guess like "half a cup" is fine.
```

**Failure** (Claude still failing after the retries in NFR-2; the transaction rolled back)
```
⚠️ I couldn't process that, and nothing was logged. Please send it again.
```

**Transcription failure** (Groq still failing after the retries in NFR-2)
```
⚠️ I couldn't transcribe that recording, and nothing was logged. Please send it again, or type it instead.
```

## 12.2 Profile setup (settled in the M3.3 design review, 2026-12-28)

**Rules**
- **Questions come from code**, one group at a time, and only for what's missing. The user can answer more or less than was asked, in any order. The one exception is an unclear detail (only an age, `04/05/1990`, "Portland"): the agent asks about it, and code holds its own question until the next reply.
- **Food and profile details in one message:** only the food is logged, and the reply asks for the details again in a separate message (until M3.10).
- **Every answer is saved and echoed.** Height and weight are shown in both metric and imperial units, whichever the user gave.
- **`/start`** asks the first group that has something missing, or shows the recap when nothing is.
- **Changes after setup** to the goal, target rate, activity level, sex, birth date or height recalculate the targets from the latest weight, from today on. The reply shows the new and old targets when they differ. A new weight alone doesn't change them, so they don't follow day-to-day swings (§7.2).

**`/start`, new user**
```
👋 I'm Bulky-Cut. Tell me what you eat, by voice or text, and I'll log it.

To work out your targets, I need a few details. What are your:
• sex (male or female, for the calorie formula)
• date of birth
• height
• current weight
```

**First group answered**
> *"Male, born March 14th 1992, 180 centimetres, 182 pounds"*
```
✅ Saved: male · born 14 Mar 1992 · 180 cm (5'11") · 182 lb (82.6 kg)

Next:
• How active are you: sedentary (little exercise), light (1–3 days a week), moderate (3–5) or very active (6–7)?
• What's your goal: bulk, cut or maintain?
I'll aim for +0.25% of your weight a week on a bulk or −0.75% on a cut, unless you give me another rate.
```

**Second group answered**
```
✅ Saved: moderately active · bulk at +0.25% a week (about 0.5 lb)

Last one: which city are you in? I need it for your timezone.
I'll send a daily summary at 21:00 and a weekly check-in on Sundays, unless you'd like other times.
```

**Setup complete**
```
🎉 You're all set.

• Sex: male
• Date of birth: 14 Mar 1992
• Height: 180 cm (5'11")
• Weight: 182 lb (82.6 kg)
• Activity: moderately active
• Goal: bulk at +0.25% a week (about 0.5 lb)
• Timezone: America/Toronto
• Daily summary: 21:00
• Weekly check-in: Sunday

To change anything, just tell me.
```

**A change after setup**
> *"Switch me to a cut at 1 lb a week"*
```
✅ Saved: cut at −0.55% a week (about 1 lb)

🎯 New targets: 2,268 kcal · P 182 · C 242 · F 64
Old targets: 2,995 kcal · P 146 · C 453 · F 67
```

**Part of a group answered, and a value outside its limits** (§15 item 23)
```
✅ Saved: male

⚠️ I didn't save your height: it should be between 120 and 230 cm.

I still need your date of birth, height and current weight.
```

**Food logged before setup is finished** (last line of the day's first food log)
```
Setup isn't finished: I still need your activity level and goal. Send /start to continue.
```

## 12.3 Later milestones (wording settled in their design reviews)

**Weigh-in**
> 🎤 *"182.4 this morning"*
>
> ⚖️ 182.4 lb (82.7 kg) · trend 181.6 (+0.4 vs. last week) · target +0.5/wk ✅ on pace

The end becomes `⚠️ off pace at +1.2/wk` outside the on-track band (§7.3), or `⏳ too early to tell your pace` with too few weigh-ins (§7.2).

**Correction**
> 🎤 *"Actually make the toast 3 slices"*
>
> ✏️ Toast updated to 3 slices (96 g): 249 kcal. Today: 411 / 3,100 kcal

> 🎤 *"Remove the rice from yesterday"*
>
> More than one entry fits "rice" yesterday. Which one did you mean?
> • White rice · 1 cup (158 g) · lunch
> • White rice · 2 cups (316 g) · dinner
>
> 🎤 *"The lunch one"*
>
> 🗑️ White rice removed (205 kcal). Yesterday: 2,435 / 3,100 kcal

**Question**
> 🎤 *"How much protein do I have left?"*
>
> **Protein left today:** 77 g
> **Today:** 1,002 / 2,995 kcal · P 69 / 146 · C 98 / 453 · F 26 / 67

> 🎤 *"How am I doing today?"*
>
> **Today:** 1,002 / 2,995 kcal · P 69 / 146 · C 98 / 453 · F 26 / 67
> **Left:** 1,993 kcal · P 77 · C 355 · F 41

> 🎤 *"How was my week?"*
>
> **Last 7 days**
> Tue 15 Dec: 2,640 / 2,995 kcal · P 172 / 146
> Wed 16 Dec: nothing logged
> …
> Today: 1,002 / 2,995 kcal · P 69 / 146
>
> **Daily average:** 2,710 kcal · P 151 · C 330 · F 82
> *Over 5 logged days, not counting today.*

> 🎤 *"How's my weight going?"*
>
> ⚖️ Last weigh-in yesterday: 182.4 lb (82.7 kg) · trend 181.6 (+0.4 vs. last week) · target +0.5/wk ✅ on pace

- *"What did I eat yesterday?"* lists that day's entries as a food log does (§12.1), by meal, with the day's totals.
- A value past its target reads `26 over` instead of what's left. What's left is shown only for today.
- The 7 days end today. The average leaves out today, which isn't over yet, and days with nothing logged.

