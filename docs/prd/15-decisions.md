# 15. Resolved questions and deferred decisions

## Resolved (design review, 2026-12-19)
1. **Fiber:** dropped from v1 entirely; not stored or shown.
2. **Applying a check-in recommendation:** always by voice or text confirmation, never automatic. Pending until the next check-in replaces it.
3. **Alcohol:** stored as `alcohol_g` and counted at 7 kcal/g in calories.
4. **Cooked vs. raw weights:** assume cooked and say so (FR-12a).
5. **Refeeds and diet breaks:** post-v1 (§14).
6. **Buttons and slash commands:** none, except `/start`. Corrections and Apply are voice/text tools (FR-11, FR-23a). Text input stays.
7. **Corrections:** edit rows in place, on any day: by ID for today's entries, otherwise by date and description, resolved in code (FR-11). There is no undo. *(Revised 2026-12-23: message-scoped undo was dropped. People correct the entries they can see rather than refer to the message that logged them, so corrections cover it.)*
8. **Portion → grams:** stated grams are used as-is; otherwise the AI estimates them, flagged `grams_source = llm_estimate` (FR-7). *(Revised 2026-12-21; USDA portion data was the original plan.)*
9. **Agent context:** last 6 exchanges within 2 hours, via `incoming_messages.reply`.
10. **Model:** Haiku 5.5 at `low` effort; escalate effort, then model, if the evaluation fails.
11. **Coaching math:** rates and bands in %bw/wk (±0.1%/wk band); regression on raw weigh-ins; days under 50% of target are incomplete; 14-day calibration before any recommendation.
12. **Schema:** created per milestone.

## Resolved (2026-12-21)
13. **Nutrition source for v1:** the AI model's own knowledge, not USDA, to get v1 running sooner. The AI supplies per-100 g values; code still does all the arithmetic. The evaluation set measures accuracy against USDA reference values, USDA arrives in M7, and moves forward if the evaluation fails (§9.2 fallback).

## Resolved (M1 design review, 2026-12-21)
14. **Who writes food-log replies:** code, from the rows the tool saved. One Claude call per log: the agent's response carries the tool call and any short text, and the tool result isn't sent back for a second turn. Claude writing the reply would need a second request (slower, against NFR-1), and could copy numbers wrong. Letting the agent write SQL through a Postgres MCP server was also considered and rejected: it means several round trips, the AI writing the arithmetic, no input validation, and no single transaction for exactly-once processing (§12.1).
15. **Reply layout:** Telegram HTML; groups per meal and day; two lines per item; natural food names; totals per day touched; assumptions in italics; agent text last (§12.1).
16. **M1 timezone:** a `DEFAULT_TIMEZONE` env var (IANA name, such as `America/Toronto`) defaulting to `UTC`, and validated at startup. Until it's set, the 3:00 am rollover happens at 03:00 UTC. From M3, the profile timezone wins and `DEFAULT_TIMEZONE` remains the fallback until onboarding is complete.

## Resolved (M3.3 design review, 2026-12-28)
17. **Who runs setup:** the agent extracts details with `update_profile`; code validates and saves them, works out what's missing and asks for it in fixed wording. An agent-written question would be composed before the answers were validated, so it could ask again for something just given. It's still one Claude call per message.
18. **Setup order:** three groups, asking only for what's missing: sex, birth date, height and weight; then activity level and goal; then the city. No setup state is stored: what's missing is worked out from the profile, so setup can stop and resume at any time.
19. **Confirming answers:** saved straight away and echoed, by voice or text; a wrong one is corrected by saying so. A recap closes setup.
20. **Setup defaults:** the target rate (§7.3), 21:00 summaries and Sunday check-ins are saved without asking, and the questions say so.
21. **Unfinished setup:** food is logged as usual, and the day's first food log ends with a one-line reminder.
22. **Birth date, not age:** asked for and stored, so age stays right. It's never estimated from an age.
23. **Profile limits:** age 18–100, height 120–230 cm, weight 70–700 lb, bulk up to 1% and cut up to 1.5% of body weight per week. A value outside them isn't saved, and the reply says why.

## Resolved (M3.9, 2026-12-28)
24. **Who answers questions about the user's data:** code. The agent's `get_summary` call only picks what to show (a day's totals, a day's foods, the last 7 days or the weight trend), and code renders it, for the same reasons as food-log replies (14). Any text the agent writes beside the call is dropped, so no number comes from the AI. The cost is that only those four things can be asked for (§12.3).

## Deferred to the design review before the relevant milestone
- **M3–M4:** exact reply wording and formatting for weigh-ins, corrections, answers, summaries and check-ins (M1's is in §12.1).
- **M5:** Railway setup and cron timing details.
- **M6:** personal foods, data export.
- **M7:** how the AI picks among USDA matches, which USDA portions map to which spoken units, and how long cached lookups are kept.
