# 11. Testing and quality
- **Unit tests, written test-first (red → green):** BMR/TDEE, trend EMA, the raw-weigh-in regression, the incomplete-day filter, the calibration and data-quality gates, the adaptive TDEE update, the on-track band, the calorie-change cap, per-100 g → per-portion scaling (including alcohol calories), the day-boundary rollover. Agent and Telegram code is tested afterwards, through the evaluation set and smoke test.
- **Agent evaluation set:** 40–60 example messages with expected items, grams and macros, run with `npm run eval`. Claude drafts the cases with expected values calculated from USDA data, looked up by hand on the FoodData Central website. This makes the eval a measure of how far the model's memory drifts from USDA. The owner reviews them and adds 10+ real messages in their own phrasing (*"2 scoops"*, *"a handful"*). Each message is sent 5 times and every answer is scored, because the model's answers vary. Pass criteria:
  - every food item found in **≥95%** of answers
  - calories within **±15%** of a hand-calculated reference in **≥95%** of answers, and within **±20%** in **≥99%** (being within 10 kcal always counts, for messages with almost no calories). When a message fits several USDA foods equally well, the closest one is the reference
  - every item logged on the right `log_date`
  - **0** malformed tool calls

  Run it before switching models or changing prompts.
- **Integration tests:** tool handlers against a test Postgres database (Docker).
- **Manual smoke test:** voice note → reply → *"make that 2"* → *"what have I eaten today?"*.

