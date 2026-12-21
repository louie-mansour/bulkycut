# Bulky-Cut — Product Requirements Document

| | |
|---|---|
| **Status** | Draft v3 (v1 uses the AI model's own nutrition knowledge; USDA moved to M7, 2026-12-21) |
| **Date** | 2026-12-21 |
| **Owner** | Louie M |
| **Scope** | Personal, single-user Telegram bot |

One file per section. File names keep the section numbers, so a reference like §7.4 lives in `07-…`. Requirement IDs: U1–U11 are in §3, FR-1–FR-24 in §4, NFR-1–NFR-6 in §10.

| § | Section | Covers |
|---|---|---|
| 1 | [Summary](01-summary.md) | What the bot does |
| 2 | [Goals and non-goals](02-goals.md) | v1 scope |
| 3 | [User stories](03-user-stories.md) | U1–U11 |
| 4 | [Functional requirements](04-functional-requirements.md) | FR-1–FR-24: input, food logging, weight, queries, profile, proactive messages |
| 5 | [Decision: store each entry as it's logged](05-decision-store-as-you-go.md) | Why there's no end-of-day batching |
| 6 | [Architecture](06-architecture.md) | Diagram, design principles, local vs. Railway |
| 7 | [Nutrition and coaching logic](07-nutrition-and-coaching.md) | Targets, trend weight, target rates, weekly check-in, adaptive TDEE |
| 8 | [Data model](08-data-model.md) | Postgres tables, day boundary |
| 9 | [Technology choices](09-technology.md) | Stack, AI model and pricing, STT, nutrition data, hosting, cost |
| 10 | [Non-functional requirements](10-non-functional-requirements.md) | NFR-1–NFR-6: latency, reliability, security, privacy, observability |
| 11 | [Testing and quality](11-testing.md) | Unit tests, evaluation set, integration and smoke tests |
| 12 | [Example interactions](12-example-interactions.md) | Reply format for food logs and undo, later-milestone examples |
| 13 | [Milestones](13-milestones.md) | M0–M7 summary (stories in [../milestones.md](../milestones.md)) |
| 14 | [Future](14-future.md) | Post-v1 ideas |
| 15 | [Resolved questions and deferred decisions](15-decisions.md) | Design-review outcomes, what each milestone's review must settle |
