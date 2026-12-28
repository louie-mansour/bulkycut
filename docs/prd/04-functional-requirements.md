# 4. Functional requirements

Priority: **P0** = MVP, **P1** = shortly after MVP, **P2** = nice to have.

## 4.1 Input and transcription
- **FR-1 (P0):** Accept Telegram **voice notes**, **audio files** and **text messages**.
- **FR-2 (P0):** Download voice notes using the Telegram Bot API `getFile` method (they arrive as OGG/Opus files) and send them to a speech-to-text (STT) service.
- **FR-3 (P0):** Start every reply to a voice note with the transcript (`🎤 "…"`), so transcription mistakes are visible.
- **FR-4 (P0):** Ignore messages from any Telegram user ID except the configured owner. Give no reply, and log the attempt.
- **FR-5 (P0):** Never process the same message twice. Deduplicate on Telegram's `message_id` (unique per user), because Telegram resends webhook updates that aren't acknowledged. Not on `update_id`: after a week with no updates, Telegram picks the next `update_id` at random, so an old one can repeat.

## 4.2 Food logging
- **FR-6 (P0):** The agent extracts every food item along with its **quantity**, **unit**, **meal type** (breakfast, lunch, dinner, snack) and **date**. Meal type comes from what you say, or from the time of day if you don't say. Date defaults to today, and phrases like "yesterday" are understood.
- **FR-7 (P0):** **Nutrition values come from the AI model's own knowledge**; v1 has no nutrition database (§9.4). All items go in **one `log_food_entries` call**, which takes per item `{food_name, quantity, unit, grams, grams_stated, meal_type, log_date, assumption, per-100 g calories, protein, carbs, fat, alcohol}`. The AI never passes per-portion macros. Grams the user states are used as-is (`grams_source = stated`). Otherwise the AI estimates grams from the portion (for example *1 slice = 28 g*), and the entry is stored with `grams_source = llm_estimate`.
- **FR-8 (P0):** **Code** calculates the portion's calories, protein, carbs, fat and alcohol by scaling the per-100 g values by grams. The per-100 g calories include alcohol at 7 kcal/g. The AI never does the arithmetic.
- **FR-9:** *Removed in v3.* Every v1 entry is an AI estimate (`source = llm`), so replies don't mark entries with `≈`. The marker comes back with the USDA lookup in M7.
- **FR-10 (P0):** **Log immediately; don't ask for confirmation.** Each entry is saved as soon as it's parsed. The reply shows each item, its macros, any assumption made (for example *"assumed whole-wheat toast"*), and today's running totals against targets.
- **FR-11 (P0):** **Corrections, by voice or text only (no buttons).** There is no undo: a wrong log is fixed by correcting its entries (§15 item 7).
  - Corrections like *"make that 3 slices"* **edit the row in place**; *"remove the shrimp"* soft-deletes it (marked deleted rather than removed). One correction can remove several entries (*"remove all of that"* after a misheard voice note). Corrections themselves can't be reversed; you fix a bad correction with another correction.
  - A correction can reach any day, in one Claude call. Today's entries reach the agent with IDs and are targeted by ID. Any other entry is targeted by its `log_date` and a description (meal, food name), and code finds the row. The agent takes these from the recent exchanges (a correction just after logging yesterday's protein bar) or from the day the user names (*"remove the shrimp from yesterday"*). If no row or more than one matches, code asks which one rather than guessing, and the entries it lists reach the agent with IDs, so the answer can target one by ID. Identical entries don't need the question: code corrects the latest.
- **FR-12 (P0):** Ask a follow-up question **only** when an estimate is impossible (for example *"I had some of that"*). Vague but estimable inputs such as *"a bowl of pasta"* are logged with the assumption stated.
- **FR-12a (P0):** A weight given for meat or grains without saying cooked or raw is assumed **cooked**, and the reply says so.
- **FR-13 (P1):** **Personal foods.** Remember foods you've defined (*"my shake is 2 scoops whey and 300 ml whole milk"*), and use their stored values instead of the AI's estimate.
- **FR-14:** *Moved to §14 (Future) in v3:* Open Food Facts lookup. USDA lookup is M7.

## 4.3 Weight logging
- **FR-15 (P0):** Recognize weigh-ins (*"182.4 this morning"*, *"weighed in at 180"*) and save them in **lbs**, one per day. Logging again on the same day replaces the earlier value.
- **FR-16 (P0):** Reply with the weigh-in, the **trend weight** (see §7) and the change since last week's trend. A wrong weigh-in is fixed by sending the right weight (it replaces the day's value); there is no undo for weigh-ins.

## 4.4 Queries
- **FR-17 (P0):** Answer natural-language questions about logged data: today's totals and what's left, a past day, the last 7 days, the weight trend.
- **FR-18:** *Removed.* No slash commands other than `/start`; everything is asked by voice or text.

## 4.5 Profile, goals and targets
- **FR-19 (P0):** **Onboarding** through `/start`, by voice or text: sex, birth date, height, current weight, activity level, goal (`bulk` | `cut` | `maintain`), target rate (§7.3 gives defaults), timezone (from the city), end-of-day summary time (default 21:00), and weekly check-in day (default Sunday). Setup can be left unfinished: food is still logged, and `/start` picks up at what's missing (§12.2).
- **FR-20 (P0):** Calculate initial targets (§7.1). Store every target change as a new dated row, so the history is kept.
- **FR-21 (P0):** You can change the goal or target rate at any time (*"switch me to a cut at 1 lb a week"*). Targets are then recalculated.

## 4.6 Proactive messages
- **FR-22 (P0):** **End-of-day summary**, sent at your configured local time (default 21:00). It shows totals against targets, a short per-meal breakdown, and protein hit or missed. It isn't sent if nothing was logged that day; instead you get a one-line nudge.
- **FR-23 (P0):** **Weekly check-in**, sent on your configured day (default Sunday) after the morning weigh-in, or at 12:00 local time if there's no weigh-in by then. It includes the actual vs. expected rate of change, estimated TDEE (total daily energy expenditure), how many days were logged, an on-track/off-track verdict, and a recommended new calorie target (§7.4), ending with a question such as *"Want me to move you to 3,250?"*
- **FR-23a (P0):** **Applying a recommendation, by voice or text.** Replying *"yes"* / *"apply it"* calls an `apply_recommendation` tool, which applies the latest check-in's recommendation if it hasn't been applied yet and writes a new `targets` row (`source = adaptive`). An unanswered recommendation stays pending until the next check-in replaces it. Recommendations are **never applied automatically**.
- **FR-24 (P0):** Scheduled jobs are **idempotent**: each one records that it ran for a given date or week, so restarts and redeploys never cause duplicate messages.

