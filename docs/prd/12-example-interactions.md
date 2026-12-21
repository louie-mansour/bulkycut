# 12. Example interactions

## 12.1 Food-log and undo replies (settled in the M1 design review, 2026-12-21)

**How a reply is built: one AI call.** The agent's single response holds its tool call (`log_food_entries` or `undo_message`) and, optionally, a short text. Code runs the tool, renders the reply from the rows it just saved, adds the agent's text, and sends it. The tool result is not sent back to Claude for a second turn. A response that calls only these tools ends the agent loop. Tools whose result the agent must read (`get_summary`, M3) still take a second turn.

**Rules**
- **Parse mode:** Telegram HTML (`<b>`, `<i>`). Food names and agent text are HTML-escaped.
- **Groups:** one group per meal and day, in the order the items appear in the tool call. The header is the meal's emoji and name in bold: 🍳 Breakfast, 🥪 Lunch, 🍽️ Dinner, 🍎 Snack. For an entry not logged for today, the day is appended: `· yesterday`, or for older days `· Sat 19 Dec`.
- **Items:** two lines each, so nothing wraps on a phone.
  - Line 1: `• <food_name> · <quantity> <unit> (<grams> g)`. The grams in parentheses are left out when the unit is already `g`.
  - Line 2, indented: `<kcal> kcal · P <protein> · C <carbs> · F <fat>`, followed by `· A <alcohol>` only when the item has alcohol. If Telegram strips plain leading spaces, indent with non-breaking spaces.
- **Food names:** natural and short, in sentence case, as the agent names them (`Whole-wheat toast`, `Cottage cheese 2%`), not in USDA style.
- **Numbers:** calories and grams are whole numbers; calories of 1,000 or more get a thousands separator. Quantities are shown as given, with trailing zeros dropped (`1.5 cups`, `2 slices`). The unit is stored in the form that reads right with its quantity (`slices`, not `slice`).
- **Totals:** one line per day the message touched, oldest first, labelled in bold `Today:`, `Yesterday:` or `Sat 19 Dec:`. They have the same layout as line 2, without targets until M3 (`Today: 328 kcal · P 32 · C 37 · F 6`). M3 adds `/ target` to each number. Alcohol appears in a totals line only when that day has some.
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

Today: 328 kcal · P 32 · C 37 · F 6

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

Yesterday: 2,640 kcal · P 172 · C 301 · F 88
Today: 1,002 kcal · P 69 · C 98 · F 26 · A 14

Assumed a regular 5% lager.
```

**Follow-up question** (an estimate is impossible, so nothing is logged and the reply is the agent's text alone)
> *"I had some of that"*
```
How much did you have? A rough guess like "half a cup" is fine.
```

**Undo**
- The header names what was removed. If every removed entry was in one meal group: `↩️ Removed <meal>: <food names>`, with the day before the meal when it isn't today (`↩️ Removed yesterday's snack: protein bar`). Otherwise: `↩️ Removed <n> items: <food name> (<meal>), …`.
- It's followed by the totals line for each day affected, so an undo that reached further back than intended is visible.
- With nothing to undo: `Nothing to undo: no food logged yet.`

> *"Scratch that"*
```
↩️ Removed breakfast: whole-wheat toast, cottage cheese 2%

Today: 0 kcal · P 0 · C 0 · F 0
```

**Failure** (Claude still failing after the retries in NFR-2; the transaction rolled back)
```
⚠️ I couldn't process that, and nothing was logged. Please send it again.
```

## 12.2 Later milestones (wording settled in their design reviews)

**Weigh-in**
> 🎤 *"182.4 this morning"*
>
> ⚖️ 182.4 lb · trend 181.6 (+0.4 vs. last week) · target +0.5/wk ✅ on pace

**Correction**
> 🎤 *"Actually make the toast 3 slices"*
>
> ✏️ Toast updated to 3 slices (96 g): 249 kcal. Today: 411 / 3,100 kcal

