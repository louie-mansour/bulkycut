# Bulky-Cut — Milestones and User Stories

| | |
|---|---|
| **Source** | [PRD](prd/README.md) (Draft v3, 2026-12-21) |
| **Date** | 2026-12-21 |

This document breaks the PRD's milestones (§13) into user stories with acceptance criteria. "I" is the owner, the bot's only user. Stories marked *(dev)* are technical stories that the owner experiences as the developer, not as the user. Each story lists the PRD sections it implements.

Conventions:
- **Story ID:** `M<milestone>.<n>`. `M<n>.0` is the design review that settles what the PRD leaves open for that milestone (§15, Deferred). M3 starts at M3.2: its design review is the first step of M3.3, and its math is split between M3.4 (targets) and M3.7 (trend), where each part is first used.
- **Test-first:** stories for pure calculations are written red → green (§11), and come before the stories that use them.
- **Schema per milestone:** each milestone's migration adds only the tables its stories use (§8).

---

## M0 — Scaffold: "hello world" of every connection

**Goal:** every external connection (Telegram, Postgres, Groq, Claude) works end to end over long polling, each behind its final interface. No food logging yet.

### M0.1 Run the project locally with one command *(dev)*
As the developer, I want `docker compose up` and `npm run dev` to be all it takes to run the bot, so that I can start working in seconds.
- [x] Node 24 + TypeScript in strict mode; `tsx watch` reloads on change
- [x] Docker Compose starts Postgres 17
- [x] Drizzle + drizzle-kit configured; `npm run db:migrate` applies migrations
- [x] Vitest wired, with one passing test
- [X] The bot connects to Telegram with the **dev bot** token over long polling

*PRD: §6.1, §9.1*

### M0.2 Catch configuration mistakes at startup *(dev)*
As the developer, I want missing or invalid environment variables to stop the app at startup with a clear error, so that I don't find out halfway through a request.
- [x] All env vars are parsed by a Zod schema at boot; the process exits with a readable message on failure
- [x] Secrets live only in `.env` (git-ignored); a `.env.example` lists every variable
- [x] pino writes structured logs

*PRD: §9.1, NFR-3*

### M0.3 Only I can use the bot
As the owner, I want the bot to ignore everyone else, so that nobody else can read or write my data.
- [x] Messages from any Telegram user ID other than `OWNER_TELEGRAM_ID` get no reply
- [x] Each ignored attempt is logged with the sender's ID
- [x] `users` migration
- [x] My `users` row is created on my first message

*PRD: FR-4, NFR-3*

### M0.4 Every message is processed exactly once
As the owner, I want each message handled once even if Telegram resends it, so that nothing is ever logged twice.
- [x] `incoming_messages` migration
- [x] Every processed message is stored in `incoming_messages` with its `telegram_update_id` and `telegram_message_id` (unique per user)
- [x] A resent message (same `telegram_message_id`) is acknowledged and skipped
- [x] Any message gets the reply `pong · message #N stored`

*PRD: FR-5, §8*

### M0.5 Voice notes are transcribed
As the owner, I want a voice note to come back as text, so that I know transcription works before building on it.
- [x] Voice notes are downloaded with `getFile` and sent to Groq Whisper large-v3-turbo behind a `Transcriber` interface
- [x] The reply is `🎤 "<transcript>"`
- [ ] Confirm whether Groq accepts OGG/Opus as-is; record the answer (and any conversion needed) in the README
- [x] Audio is never written to disk or the database once transcribed

*PRD: FR-2, §9.3, NFR-4*

### M0.6 Claude answers a text message
As the developer, I want a text message to get a one-line reply from Claude, so that the AI connection and its cost logging are proven.
- [x] Calls Haiku 5.5 behind an `LlmClient` interface; model and effort come from env vars
- [x] Input tokens, output tokens and latency are logged for every call

*PRD: §9.2, NFR-5*

*M0.7 (USDA lookup) moved to M7 in PRD v3: until then, nutrition values come from the AI model's own knowledge (PRD §9.4).*

---

## M1 — Text food logging

**Goal:** I can log meals by text, and see the breakdown and today's totals. Targets don't exist yet (they arrive in M3), so totals are shown without "/ target".

### M1.0 Design review: reply wording *(dev)*
- [x] Settle the reply format for food logs and undo (§12 examples as the starting point): code renders it from the saved rows, in one Claude call (PRD §12.1, §15 items 14–15)
- [x] Settle the M1 timezone: until onboarding (M3), `log_date` uses a default timezone from an env var: `DEFAULT_TIMEZONE`, an IANA name defaulting to `UTC` (PRD §15 item 16)

*PRD: §15 Deferred*

### M1.1 Nutrition math is correct and tested *(dev)*
As the developer, I want the macro arithmetic in tested pure functions, so that the AI never does maths and the numbers can be trusted.
- [x] Per-100 g → per-portion scaling for calories, protein, carbs, fat and alcohol
- [x] Calories include alcohol at 7 kcal/g
- [x] Day boundary: `log_date` in local time with a 3:00 am rollover (1:00 am counts as the previous day)
- [x] All written test-first

*PRD: FR-7, FR-8, §8 Day boundary, §11*

### M1.2 Log a food by text
As the owner, I want to type what I ate and have it logged with its macros, so that logging takes one message and no forms.
- [x] `food_entries` migration
- [x] One agent with tools; the agent calls `log_food_entries` with `{food_name, quantity, unit, grams, grams_stated, meal_type, log_date, assumption, per-100 g calories, protein, carbs, fat, alcohol}` per item, from its own knowledge, never per-portion macros
- [x] Per-100 g values are stored on the entry; code scales them by grams to get the macros (M1.1)
- [x] Entries are saved immediately, with no confirmation step
- [x] The `incoming_messages` row and its entries are saved in one transaction, so if handling fails, Telegram's resend is processed instead of skipped as already received
- [x] The reply lists each item with quantity, grams and macros, then today's running totals, in the §12.1 format
- [x] Code renders the reply from the saved rows, with the agent's text (if any) added at the end; logging takes one Claude call, and the tool result isn't sent back
- [x] `DEFAULT_TIMEZONE` (IANA, default `UTC`) is added to the Zod config and `.env.example`, and sets `log_date`

*PRD: U3, FR-6, FR-7, FR-8, FR-10, §6 principles 1–2, §12.1*

### M1.3 Log several foods and meals in one message
As the owner, I want to describe a whole meal or several meals in one message, so that I don't send one message per item.
- [x] Every food item is extracted with quantity, unit, meal type and date
- [x] Meal type comes from what I say, or from the time of day if I don't say
- [x] All items are logged in **one** `log_food_entries` call

*PRD: U2, FR-6, FR-7*

### M1.4 Vague input is logged with the assumption stated
As the owner, I want vague but estimable descriptions logged straight away with the assumption shown, so that I'm not interrupted with questions.
- [x] Assumptions appear in the reply (e.g. *"assumed whole-wheat toast"*) and are stored in `assumptions`
- [x] Meat or grain weights with no cooked/raw word are assumed **cooked**, and the reply says so
- [x] Grams I state are used as-is (`grams_source = stated`); otherwise the AI estimates them from the portion (`grams_source = llm_estimate`)
- [x] A follow-up question is asked **only** when an estimate is impossible (*"I had some of that"*)

*PRD: FR-7, FR-12, FR-12a*

### M1.5 Log food for an earlier day
As the owner, I want to say *"yesterday I forgot a protein bar"*, so that my history stays complete.
- [x] Relative dates (*"yesterday"*, *"last night"*) set `log_date` and override the 3:00 am rule
- [x] The reply makes clear which day the entry went to

*PRD: U10, FR-6*

### M1.6 The bot remembers the last few exchanges
As the owner, I want the bot to understand references to what I just said, so that *"the toast"* and *"same again"* resolve correctly.
- [x] Every bot reply is stored in `incoming_messages.reply`, as data rather than Telegram HTML, and the message it answers in `incoming_messages.text`
- [x] The agent receives: the current message, today's entries with IDs, and the last 6 exchanges from at most the past 2 hours
- [x] The agent never receives the full chat history

*PRD: §6 principle 3*

### M1.7 Agent calls are cheap, fast and resilient *(dev)*
As the developer, I want each agent request to be small, cached and retried on failure, so that it stays under budget and doesn't drop messages.
- [x] System prompt and tool definitions are marked cacheable
- [x] Logging runs at `low` effort; model and effort per task come from env vars
- [x] Tool inputs use strict tool use (schema-guaranteed) and are validated with Zod
- [x] Claude calls retry up to 2 times with exponential backoff, then send a clear error message
- [x] A "typing…" indicator is sent as soon as a message arrives

*PRD: §9.2, NFR-1, NFR-2*

### M1.8 First 20 evaluation cases *(dev)*
As the developer, I want `npm run eval` to score the agent on known messages, so that I can change prompts or models without guessing, and know how far the model's nutrition values drift from USDA.
- [x] 20 cases with expected items, grams and macros, calculated from USDA data looked up by hand
- [x] Reports: items found (target ≥95% of messages), calories within ±15%, malformed tool calls (target 0)

*PRD: §11*

### M1.9 Fix what the first evaluation found *(dev)*
As the developer, I want the problems `make eval` exposed fixed, so that messages aren't lost or logged wrongly in daily use. Seen with Haiku 5.5 at `low` effort; results vary between runs, so compare several.
- [x] Claude calls no longer fail on the 10 s timeout (`REQUEST_TIMEOUT_MS` in `anthropicLlmClient.ts`): about one of the 20 messages per run does, and nothing is logged. Cause: Haiku writing endless digits in `alcohol_per_100g`, so the per-100 g values are now strings with a digit limit
- [x] Malformed `log_food_entries` calls no longer lose the message: the agent asks Claude once more. Two forms seen, despite strict tool use: `entries` sent as a string instead of an array ("a cup of 2% cottage cheese"), and an extra filler entry with quantity 0 ("two bananas")
- [x] Every food in a message is logged: rarely, Haiku logs one food and leaves out the rest, such as the toast in "half an avocado on a slice of white toast". When a single entry doesn't account for the whole message, the agent asks Claude once more. The prompt also says foods eaten together are separate entries, since "smashed avocado on sourdough" was usually logged as one
- [x] "a coffee yesterday and today" logs one coffee on each day. The evaluation set checks `log_date`, with a case for this. Cause: `log_date` was optional, and Haiku left it out even for "last night", so everything landed on today; it's now required
- [x] The canned tuna reference is confirmed or replaced: the message doesn't say light or white, or salted or not, and USDA's entries for those run from 86 to 128 kcal per 100 g (173709, 171986, 175158), so the closest one is used. Haiku's 116 matches 171986
- [x] Calories far from what the food's own macros add up to, such as a Big Mac at 120 kcal per 100 g, make the agent ask Claude once more
- [x] `make eval` meets every target (PRD §11) in one run, with 5 answers per message in place of 3 runs in a row. Occasional misses are expected: come back to accuracy only if the eval starts failing or real messages are logged wrong

*PRD: §11, §9.2, NFR-1, NFR-2*

---

## M2 — Voice

**Goal:** a voice note logs food exactly as text does, and fast enough to use while eating.

### M2.1 Log food by voice
As the owner, I want to send a voice note describing what I ate, so that I can log without typing.
- [x] The M0 `Transcriber` output feeds the same agent as text
- [x] Voice notes and audio files are both accepted
- [x] `incoming_messages.input_type` is stored (the transcript is already stored in `text`, since M1.6)

*PRD: U1, FR-1, FR-2*

### M2.2 See what the bot heard
As the owner, I want every voice reply to start with the transcript, so that I can spot transcription mistakes.
- [x] Replies to voice notes start with `🎤 "…"`

*PRD: FR-3*

### M2.3 Food words are transcribed accurately *(deferred)*
As the owner, I want food names and units recognized reliably, so that "cottage cheese" isn't heard as something else.

Deferred on 2026-12-27. A vocabulary hint was tried on synthetic speech: common foods, including cottage cheese, were already right without it, and results on rare ones were mixed. Revisit if real voice notes show food words being misheard. First option: tell Claude the text is a transcript, so it can work out misheard foods.

*PRD: §9.3*

### M2.4 Replies are fast, and I can see where the time goes
As the owner, I want a reply within a few seconds, so that logging doesn't feel slow.
- [x] Latency is logged per stage (download, STT, each agent turn, reply) along with update ID and tokens
- [ ] Measured on real use: median under 6 s, 95th percentile under 12 s

*PRD: NFR-1, NFR-5*

### M2.5 Transcription failures are handled clearly
As the owner, I want a clear message if transcription fails, so that I know to resend or type instead.
- [x] STT calls retry up to 2 times with exponential backoff
- [x] After that, the bot replies with a clear error and suggests typing the message

*PRD: NFR-2*

---

## M3 — Profile, targets, weight

**Goal:** the bot knows my stats and goal, shows totals against targets, tracks my weight trend, answers questions, and lets me correct entries.

### M3.2 Services own their storage interfaces *(dev)*
As the developer, I want services to declare what they store in domain terms and repositories to adapt to that, so that M3's new repositories and the M4 scheduler share one set of interfaces and no row shapes leak into services.
- [x] The repository interfaces, `Repositories` and `Transaction` live in one module under `src/service`, shared by the message handler and the M4 scheduler
- [x] Their types are domain types (e.g. `StoredMessage`, `FoodEntry`), not Drizzle's `$inferSelect`/`$inferInsert`; repositories map rows to and from them
- [x] Nothing in `src/service` or `src/controller` imports from `src/repository`; only the composition root (`src/index.ts`) and tests do
- [x] Row-shaping helpers leave the service (`newFoodEntryRecord` moves into the food entry repository)
- [x] Test fakes implement the service-owned interfaces; existing tests pass with only type and shape changes
- [x] The interim `*Record` note is removed from CLAUDE.md's naming rules
- [x] Done before M3.3, so the profile, targets and weigh-in repositories are written in this shape from the start

*PRD: §6*

### M3.3 Set up my profile with /start
As the owner, I want to give my stats and goal once, by voice or text, so that targets are calculated for me.
- [x] Design review, before any code: settle question order, wording, and how answers given by voice are confirmed
- [x] `/start` collects sex, birth date, height, current weight, activity level, goal, target rate, timezone, end-of-day summary time and check-in weekday
- [x] Target rate defaults per goal (bulk +0.25%, cut −0.75%, maintain 0)
- [x] `weigh_ins` migration (one row per user per `log_date`)
- [x] Profile columns added to `users`; the starting weight is saved as a weigh-in
- [x] `log_date` now uses my profile timezone instead of the M1 default

*PRD: U9, FR-19, §7.3, §12.2*

### M3.4 See my totals against my targets
As the owner, I want every food reply to show what's left of my targets, so that I can plan the rest of the day.
- [x] Target math in tested pure functions, written test-first before the rest of this story:
  - [x] Mifflin–St Jeor BMR (male and female); TDEE by activity factor
  - [x] Calorie target = TDEE + (weekly change in lb × 3500 ÷ 7)
  - [x] Macros: protein 1.0 g/lb on a cut, 0.8 g/lb otherwise; fat 0.35 g/lb, never below 20% of calories; carbs fill the rest
- [x] `targets` migration (append-only; the latest `effective_from` wins)
- [x] Initial targets are calculated and stored with `source = initial`
- [x] Food-log replies show totals as `eaten / target` for calories and each macro

*PRD: U3, FR-20, §7.1, §11*

### M3.5 Change my goal at any time
As the owner, I want to say *"switch me to a cut at 1 lb a week"*, so that my targets follow my plans.
- [x] `update_profile` changes goal, rate or other profile fields
- [x] Targets are recalculated and stored as a new dated row (`source = manual`); the old row is kept
- [x] The reply shows old and new targets

*PRD: FR-21, FR-20*

### M3.6 Log my morning weight
As the owner, I want to say *"182.4 this morning"*, so that the app can track my trend.
- [x] `log_weight` stores the value in lb; a second weigh-in the same day replaces the first
- [x] A wrong weigh-in is fixed by sending the right one; there is no undo for weigh-ins

*PRD: U5, FR-15, FR-16*

### M3.7 See my weight trend when I weigh in
As the owner, I want each weigh-in reply to show the trend, so that I don't overreact to one reading.
- [ ] Trend math in tested pure functions, written test-first before the rest of this story:
  - [ ] Trend weight: EMA with α = 0.1, carried across missed days
  - [ ] Weekly rate: linear regression slope over the last 14 days of **raw** weigh-ins, as %bw/wk
- [ ] The reply shows the weigh-in, trend weight, change vs. last week's trend, and on-pace status against the target rate

*PRD: FR-16, §7.2, §11, §12.3*

### M3.8 Correct or remove a single entry
As the owner, I want to say *"make that 3 slices"* or *"remove the shrimp"*, so that small mistakes are easy to fix.
- [ ] `edit_entry` updates the row in place (macros recalculated by code)
- [ ] `delete_entry` soft-deletes one row
- [ ] Today's entries are targeted by ID; an entry on another day by its date and a description (meal, food name), which code matches to one row (*"remove the shrimp from yesterday"*, or a correction just after a backfill)
- [ ] If no row or more than one matches, the reply asks which one instead of guessing
- [ ] One message can remove several entries (*"remove all of that"* after a misheard voice note)
- [ ] Corrections can't be reversed; a bad correction is fixed with another correction

*PRD: U4, FR-11*

### M3.9 Ask questions about my data
As the owner, I want to ask *"how much protein do I have left?"* or *"what did I eat yesterday?"*, so that I can plan.
- [ ] `get_summary` covers today's totals and what's left, a past day, the last 7 days, and the weight trend
- [ ] All numbers in the answer come from code, not from the AI

*PRD: U6, FR-17*

### M3.10 Mixed messages just work
As the owner, I want *"182 this morning, and I had oatmeal"* to log both, so that I don't split messages by type.
- [ ] One message can trigger a weigh-in, food logs, corrections and a question; the reply covers all of them

*PRD: §6 principle 2*

### M3.11 Complete the evaluation set *(dev)*
As the developer, I want the full evaluation set passing before real use, so that model and prompt choices are backed by evidence.
- [ ] 40–60 cases, including weigh-ins, corrections, questions and mixed messages
- [ ] 10+ real messages in my own phrasing (*"2 scoops"*, *"a handful"*)
- [ ] Passes every target in PRD §11: items found, calories, `log_date` and malformed tool calls; if not, raise effort, then model, then bring the nutrition database forward (§9.2 fallback)

*PRD: §11, §9.2*

---

## M4 — Proactive coaching

**Goal:** the bot messages me each evening and each week, tells me whether I'm on pace, and recommends calorie changes that I approve by voice or text.

### M4.0 Design review: summary and check-in wording *(dev)*
- [ ] Settle the end-of-day summary, nudge and check-in message formats

*PRD: §15 Deferred*

### M4.1 Coaching math is correct and tested *(dev)*
As the developer, I want every check-in number to come from tested pure functions.
- [ ] Incomplete-day filter: intake below 50% of the day's target is excluded
- [ ] Data-quality gate: ≥5 of 7 complete days and ≥4 weigh-ins
- [ ] Calibration gate: no recommendation before 14 days of data that pass the quality checks
- [ ] Estimated TDEE over 14 days, blended 70% old / 30% new; the first blend uses the formula TDEE
- [ ] Verdict: on track within ±0.1%/wk of target; otherwise too fast or too slow
- [ ] Recommendation: TDEE + goal adjustment, capped at ±250 kcal/week, rounded to 50 kcal
- [ ] All written test-first

*PRD: §7.4, §11*

### M4.2 Scheduled messages are never duplicated *(dev)*
As the developer, I want scheduled jobs to run once per day or week even across restarts.
- [ ] `scheduled_runs` migration (pk: `job_name + run_key`)
- [ ] node-cron runs in-process and evaluates times in my profile timezone
- [ ] A job records its run before or atomically with sending; a restart never sends twice

*PRD: FR-24, §8*

### M4.3 Get an end-of-day summary
As the owner, I want a summary each evening, so that I see how the day went without asking.
- [ ] Sent at my configured time (default 21:00 local)
- [ ] Shows totals vs. targets, a short per-meal breakdown, and protein hit or missed
- [ ] If nothing was logged, a one-line nudge is sent instead

*PRD: U7, FR-22*

### M4.4 Get a weekly check-in
As the owner, I want a weekly check-in with a verdict and a recommendation, so that I can change course early.
- [ ] `check_ins` migration (unique per user per `week_start`)
- [ ] Sent on my check-in day, right after the morning weigh-in, or at 12:00 local if there's no weigh-in by then
- [ ] Shows actual vs. target rate, estimated TDEE, days logged, the verdict, and a recommended calorie target
- [ ] Ends with a question such as *"Want me to move you to 3,250?"*
- [ ] Code calculates every number; the AI only writes the message

*PRD: U8, FR-23, §7.4*

### M4.5 Check-ins are honest about missing data
As the owner, I want the check-in to tell me when there isn't enough data, so that I'm not given a recommendation built on gaps.
- [ ] Failing the data-quality gate: report, no calorie change, and a note about the gaps
- [ ] During calibration: report with *"calibrating: recommendations start next week"*
- [ ] `recommended_calories` is null in both cases

*PRD: §7.4 items 2–3*

### M4.6 Apply a recommendation by voice or text
As the owner, I want to reply *"yes"* or *"apply it"*, so that accepting a change takes one message.
- [ ] `apply_recommendation` applies the latest check-in's recommendation if it hasn't been applied
- [ ] Writes a new `targets` row (`source = adaptive`) and sets `applied_at`
- [ ] An unanswered recommendation stays pending until the next check-in replaces it
- [ ] Nothing is ever applied automatically

*PRD: FR-23a, §7.4 item 7*

---

## M5 — Deploy to Railway

**Goal:** the production bot runs on Railway, survives redeploys, and gets a week of real use.

### M5.0 Design review: Railway setup *(dev)*
- [ ] Settle Railway project layout, pre-deploy command, and cron timing details

*PRD: §15 Deferred*

### M5.1 Receive updates by webhook in production *(dev)*
As the developer, I want production to use a webhook and local to keep long polling, with no code differences beyond env vars.
- [ ] Hono HTTP server serves grammY's `webhookCallback` at `POST /telegram/<secret-path>`
- [ ] Requests without the correct `secret_token` header are rejected
- [ ] An env var selects polling or webhook mode

*PRD: §6.1, NFR-3*

### M5.2 Health check *(dev)*
- [ ] `GET /healthz` returns 200 when the process and database connection are up

*PRD: NFR-5*

### M5.3 Migrations run on deploy *(dev)*
- [ ] Railway's pre-deploy command runs migrations; a failed migration blocks the deploy

*PRD: §6.1*

### M5.4 Production is secure and always on *(dev)*
- [ ] The production bot token and all secrets are Railway env vars only
- [ ] Railway Postgres is not publicly exposed
- [ ] Service sleeping is disabled, so cron jobs fire

*PRD: NFR-3, §9.5*

### M5.5 Nothing is lost or duplicated across a redeploy
As the owner, I want to keep using the bot during deploys, so that I never lose an entry or get a duplicate message.
- [ ] A redeploy mid-day loses no entries and causes no duplicate replies or scheduled messages (verified manually)

*PRD: NFR-2, FR-24*

### M5.6 Claude can read production logs *(dev)*
As the developer, I want Claude Code to read production logs, so that decisions about what to improve come from real use.
- [ ] Claude Code reads logs through the Railway CLI, with only the log commands (`railway logs`, `railway o11y query`) allowed without asking
- [ ] The `Handled message` fields and log levels can be searched in Railway
- [ ] Median and 95th percentile latency per stage can be worked out from production logs
- [ ] The README says how to run a log review, and that some warnings contain words from messages
- [ ] Decide whether Railway's log retention (7 days on Hobby) is enough, or whether the summaries need storing

*PRD: NFR-1, NFR-5*

### M5.7 A week of real use
As the owner, I want to use the production bot for a week, so that I know it's ready to rely on.
- [ ] Manual smoke test passes: voice note → reply → *"make that 2"* → *"what have I eaten today?"*
- [ ] Latency meets NFR-1 on real messages
- [ ] Monthly cost projects under $10

*PRD: §11, NFR-1, Goal 5*

---

## M6 — P1 polish

**Goal:** faster repeat entries, my data in my hands, and visible costs.

### M6.0 Design review *(dev)*
- [ ] Settle personal foods and data export details

*PRD: §15 Deferred*

### M6.1 Remember my usual foods
As the owner, I want to define *"my shake is 2 scoops whey and 300 ml whole milk"* and then just say *"my usual shake"*, so that repeat entries are quick and consistent.
- [ ] `personal_foods` migration
- [ ] Defining a personal food stores its grams per serving and per-serving macros
- [ ] A personal food's stored values are used instead of the AI's estimate; entries use `source = personal`

*PRD: U11, FR-13*

### M6.2 Export my data
As the owner, I want to say *"export my data"* and get a CSV, so that my data is mine.
- [ ] The bot sends a CSV of all food entries and weigh-ins as a Telegram document

*PRD: NFR-6*

### M6.3 Track AI costs *(dev)*
As the developer, I want every Claude call recorded with its token counts, so that I can check spending.
- [ ] `llm_usage` migration; one row per call with model, input, output and cache-read tokens, and purpose

*PRD: NFR-5, §8*

---

## M7 — USDA nutrition data

**Goal:** nutrition values come from USDA FoodData Central instead of the AI model's memory, so every entry traces back to a real record and AI values are only a marked fallback.

### M7.0 Design review *(dev)*
- [ ] Settle how the AI picks among USDA matches, which USDA portions map to which spoken units, and how long cached lookups are kept

*PRD: §15 Deferred*

### M7.1 Look up a food in USDA *(dev)*
As the developer, I want USDA search behind a `FoodDb` interface, so that the nutrition database connection is proven before the agent depends on it.
- [ ] Calls USDA FoodData Central behind a `FoodDb` interface; the API key comes from an env var
- [ ] Foundation and SR Legacy are searched before Branded
- [ ] Results include name, FDC ID, per-100 g calories, protein, carbs, fat and alcohol, and USDA portions

*PRD: §9.4*

### M7.2 Portion → grams is correct and tested *(dev)*
As the developer, I want portions converted to grams in tested pure functions, so that portion sizes come from USDA rather than the AI.
- [ ] Stated grams used as-is; otherwise a USDA portion (e.g. *1 slice = 28 g*); `grams_source = usda_portion`
- [ ] With no fitting USDA portion, the AI's gram estimate is used (`grams_source = llm_estimate`)
- [ ] All written test-first

*PRD: §9.4, §11*

### M7.3 Foods are logged from USDA data
As the owner, I want my entries based on USDA records, so that the numbers are accurate and auditable.
- [ ] Migration adds `usda` to `source`, `usda_portion` to `grams_source`, and a `source_ref` column (FDC ID)
- [ ] The agent calls one batched `search_food` for all items, picks a match per item, and passes `log_food_entries` an `fdc_id` instead of per-100 g values
- [ ] USDA's per-100 g values are stored on the entry, so M1.1 scaling and M3.8 edits work unchanged
- [ ] With no reasonable match, the AI's own values are used (`source = llm`) and the entry is marked `≈` in replies

*PRD: §9.4*

### M7.4 USDA lookups are cached *(dev)*
As the developer, I want repeated searches served from Postgres, so that replies are faster and stay inside USDA's rate limit.
- [ ] `food_cache` migration, keyed by normalized query
- [ ] A cache hit skips the USDA call

*PRD: §8, §9.4*

### M7.5 USDA beats memory on the evaluation set *(dev)*
As the developer, I want the evaluation set re-run after the switch, so that I know USDA actually improved accuracy.
- [ ] `npm run eval` passes the same criteria as M3.11
- [ ] Calorie accuracy is compared with the v1 (memory-only) run and the result recorded

*PRD: §11*

---

## Traceability: PRD user stories → milestone stories

| PRD story | Milestone stories |
|---|---|
| U1 Voice logging | M2.1 |
| U2 Several foods in one message | M1.3 |
| U3 Breakdown and running totals | M1.2 (totals), M3.4 (vs. targets) |
| U4 Correct or remove | M3.8 |
| U5 Log weight | M3.6, M3.7 |
| U6 Ask questions | M3.9 |
| U7 End-of-day summary | M4.3 |
| U8 Weekly check-in | M4.4, M4.5, M4.6 |
| U9 Profile and goal | M3.3, M3.5 |
| U10 Log for an earlier time | M1.5 |
| U11 Usual foods | M6.1 |

## Gaps in the PRD that these stories resolve

1. **Totals before targets exist.** FR-10 says replies show totals against targets, but `targets` arrives in M3. M1 shows totals alone (M1.2); M3.4 adds the targets.
2. **Timezone before onboarding.** The 3:00 am day boundary needs a timezone, but onboarding is in M3. M1 uses `DEFAULT_TIMEZONE` (default `UTC`, M1.0); M3.3 switches to the profile value.
3. **No fixes before M3.** There is no undo, and corrections arrive in M3.8, so until then a wrong entry stays in the log.
