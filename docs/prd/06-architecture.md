# 6. Architecture

```
 ┌──────────────┐  voice / text  ┌───────────────────────────────────────────────┐
 │   Telegram   │ ─────────────▶ │  Bot service (Node + TypeScript, grammY)      │
 │    client    │ ◀───────────── │                                               │
 └──────────────┘    replies     │  1. Auth guard (owner ID) + update dedupe     │
                                 │  2. Voice? → download → STT → transcript      │
                                 │  3. Agent loop (Claude + tools)               │
                                 │       ├─ log_food_entries → Postgres          │
                                 │       ├─ edit/delete_entry→ Postgres          │
                                 │       ├─ log_weight       → Postgres          │
                                 │       ├─ get_summary      → Postgres          │
                                 │       ├─ update_profile   → Postgres          │
                                 │       └─ apply_recommendation → Postgres      │
                                 │  4. Format reply (text only, no buttons)      │
                                 │                                               │
                                 │  Scheduler (node-cron, in-process)            │
                                 │       ├─ end-of-day summary                   │
                                 │       └─ weekly check-in (code math + Claude) │
                                 └───────────────┬───────────────────────────────┘
                                                 │
                                         ┌───────▼───────┐
                                         │  PostgreSQL   │
                                         └───────────────┘
```

**Key design principles**
1. **The AI understands the request; code does the arithmetic.** The AI parses language, supplies per-100 g nutrition values and gram estimates, and writes free text: follow-up questions, the check-in message. Macro calculations, totals, TDEE and trend weight are all deterministic TypeScript functions with unit tests. Replies to food logs and answers to questions about the user's data are rendered by code from what was saved (§12.1), so they take one AI call.
2. **One agent with tools, not a hand-written intent router.** Food logs, weigh-ins, corrections and questions all go through one agent, which picks the right tool. Mixed messages like *"182 this morning, and I had oatmeal"* then just work.
3. **Short conversation memory.** The agent receives the current message, today's entries with their IDs (so it can resolve *"remove the shrimp"*), the profile and targets, and the **last 6 exchanges from at most the past 2 hours** (bot replies are stored as data in `incoming_messages.reply`, never as Telegram HTML). It never receives the full chat history. This keeps every request small and cheap. It also bounds what a vague reference can resolve to, so *"same again"* means what you just logged, not a meal from hours ago. Entries on other days are still reachable by naming the day (FR-11).
4. **Swappable providers.** STT and the AI model sit behind interfaces (`Transcriber`, `LlmClient`) and are chosen by environment variables, so providers can change without code changes. A `FoodDb` interface arrives with the USDA lookup in M7.

## 6.1 Local vs. Railway

| | Local | Railway |
|---|---|---|
| Telegram updates | **Long polling** (no public URL needed) | **Webhook** at `POST /telegram/<secret-path>`, checked with Telegram's `secret_token` header |
| Database | Postgres 17 in Docker Compose | Railway Postgres plugin (managed database add-on) |
| Migrations | `npm run db:migrate` | Run on deploy (pre-deploy command) |
| Config | `.env` file | Railway environment variables |
| Bot token | **A separate dev bot** from @BotFather | The production bot |

Use a separate dev bot, because Telegram allows only one way of receiving updates per bot: long polling and a webhook on the same bot token conflict.

