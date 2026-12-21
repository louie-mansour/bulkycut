# 2. Goals and non-goals

## Goals
1. **Low-friction logging.** Logging a meal should take one voice note and no forms.
2. **Good-enough macros, from tested code.** In v1, the AI model supplies nutrition values per 100 g from its own knowledge, and code does all the arithmetic. The evaluation set (§11) checks those values against USDA reference data. If they drift too far, the USDA lookup (M7) moves forward.
3. **Running totals.** You can see at any time what you've eaten today against your targets.
4. **Goal coaching.** Use the weight trend and intake data to say whether you're on pace, and recommend calorie changes based on evidence.
5. **Cheap to run.** Target under $10/month in total, hosting included.
6. **Runs locally first**, then deploys to Railway with no code changes beyond environment variables.

## Non-goals (v1)
- Multiple users, public sign-up, billing.
- A web or mobile UI beyond Telegram.
- Inline buttons and slash commands (other than `/start`, which Telegram sends on first open). Every action is a voice or text message.
- Fiber and other micronutrients (vitamins, minerals, sodium).
- Pausing the goal for refeeds or diet breaks (see §14, Future).
- Logging food from photos or barcodes (see §14, Future).
- Looking foods up in a nutrition database before M7 (USDA FoodData Central, §9.4). Open Food Facts comes later (see §14, Future).
- Workout tracking.
- Medical or clinical nutrition advice.

