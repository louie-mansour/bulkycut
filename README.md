# Bulky-Cut

A single-user Telegram bot for logging food and weight by voice or text. See [docs/PRD.md](docs/PRD.md) and [docs/milestones.md](docs/milestones.md).

## Run locally

Requires Node 24+ and Docker.

```sh
cp .env.example .env      # then set TELEGRAM_BOT_TOKEN (your *dev* bot) and OWNER_TELEGRAM_ID
npm install
docker compose up -d      # Postgres 17 on localhost:5433
npm run db:migrate        # apply migrations
npm run dev               # bot over long polling, reloads on change
```

Every environment variable is listed in [.env.example](.env.example) and validated at startup by `src/config/config.ts`. A missing or invalid value stops the app with a message naming each bad variable. Secrets live only in `.env`, which is git-ignored.

Logs are JSON lines from pino (what Railway expects); `npm run dev` pipes them through `pino-pretty` for reading. Set `LOG_LEVEL=debug` for more detail.

The bot answers only `OWNER_TELEGRAM_ID`; anyone else gets no reply, and each attempt is logged as a warning with their user ID. Message @userinfobot on Telegram to find your ID.

Use a separate dev bot from @BotFather. Telegram allows only one way of receiving updates per token, so the dev bot (long polling) and the production bot (webhook) must differ.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Run the bot with `tsx watch` |
| `npm test` | Run all tests once. Needs `docker compose up`: `*.db.test.ts` files run against a separate `bulky_cut_test` database, created and migrated automatically (override with `TEST_DATABASE_URL`) |
| `npm run typecheck` | Type-check with `tsc` |
| `npm run db:generate` | Generate a migration from `src/db/schema.ts` |
| `npm run db:migrate` | Apply pending migrations |
