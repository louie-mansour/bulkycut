# 8. Data model (Postgres)

**Tables are created per milestone:** each milestone's migration adds only the tables it uses. M0/M1 create `users`, `incoming_messages` and `food_entries`; the rest arrive with the milestone that needs them, so open design questions aren't frozen into the schema early.

```
users
  id (pk) · telegram_user_id (unique) · timezone · sex · birth_date
  height_cm · activity_level · goal (bulk|cut|maintain)
  target_rate_pct_per_week · eod_summary_time · checkin_weekday
  created_at · updated_at

targets                        -- append-only; the latest effective_from wins
  id · user_id · effective_from (date) · calories · protein_g · carbs_g · fat_g
  source (initial|adaptive|manual) · reason · created_at

incoming_messages              -- one row per Telegram message processed
  id · user_id · telegram_update_id · telegram_message_id (unique per user)
  input_type (voice|text) · text · reply (jsonb) · created_at
                               -- input_type is voice for audio files too, and null for messages from before M2.1
                               -- text is the message as the agent read it: typed text, or a voice note's transcript
                               -- reply is the logged entries and the agent's text, not the rendered Telegram message
                               -- text and reply feed the agent's 6-exchange / 2-hour context

food_entries
  id · user_id · incoming_message_id (fk; the message that logged it) · log_date (local date)
  eaten_at (timestamptz) · meal_type · description (as spoken)
  food_name (as the AI named it) · quantity · unit · grams
  grams_source (stated|llm_estimate)
  calories_per_100g · protein_per_100g · carbs_per_100g · fat_per_100g · alcohol_per_100g
                               -- as supplied by the AI; edits rescale from these without asking it again
  calories · protein_g · carbs_g · fat_g · alcohol_g   -- calories include alcohol at 7 kcal/g
  source (llm|personal)
                               -- M7 adds grams_source usda_portion, source usda, and source_ref (FDC id)
  assumptions (text) · deleted_at · updated_at · created_at
                               -- corrections update the row in place; deletes are soft

weigh_ins
  id · user_id · log_date (unique per user) · weight_lb · measured_at · created_at

check_ins                      -- also makes the weekly job idempotent
  id · user_id · week_start (unique per user) · avg_intake · trend_rate_pct_wk
  target_rate_pct_wk · est_tdee · days_complete · weigh_in_count · verdict
  recommended_calories (null while calibrating or data-quality fails)
  applied_at (null = pending) · created_at

scheduled_runs                 -- idempotency for end-of-day summaries and other jobs
  job_name · run_key (e.g. 2026-12-19) · ran_at   (pk: job_name + run_key)

personal_foods (P1)
  id · user_id · name · aliases[] · grams_per_serving · per-serving macros

food_cache (M7)                -- caches USDA lookups to cut latency and stay within API limits
  query_normalized · fdc_id · payload (jsonb) · fetched_at

llm_usage (P1)                 -- tracks cost
  id · created_at · model · input_tokens · output_tokens · cache_read_tokens · purpose
```

**Day boundary:** `log_date` is set in your timezone, with a **3:00 am rollover**, so food eaten at 1:00 am counts toward the previous day. The agent overrides this whenever you name a day (*"yesterday"*).

