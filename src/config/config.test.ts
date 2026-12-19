import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig } from "./config.js";

const validEnv = {
  TELEGRAM_BOT_TOKEN: "123456:ABC-def_ghi",
  DATABASE_URL: "postgres://bulky:bulky@localhost:5433/bulky_cut",
  OWNER_TELEGRAM_ID: "987654321",
};

describe("parseConfig", () => {
  it("returns typed config from a valid environment", () => {
    expect(parseConfig(validEnv)).toEqual({
      telegramBotToken: "123456:ABC-def_ghi",
      databaseUrl: "postgres://bulky:bulky@localhost:5433/bulky_cut",
      ownerTelegramId: 987654321,
      logLevel: "info",
    });
  });

  it("accepts an explicit log level", () => {
    expect(parseConfig({ ...validEnv, LOG_LEVEL: "debug" }).logLevel).toBe("debug");
  });

  it("accepts a postgresql:// URL", () => {
    const url = "postgresql://u:p@db.internal:5432/app";
    expect(parseConfig({ ...validEnv, DATABASE_URL: url }).databaseUrl).toBe(url);
  });

  it("reports a missing variable by name", () => {
    const { TELEGRAM_BOT_TOKEN: _, ...env } = validEnv;
    const err = errorFor(env);
    expect(err.message).toContain("TELEGRAM_BOT_TOKEN");
    expect(err.message).toContain("required");
  });

  it("treats an empty value as missing", () => {
    // `.env.example` ships with `TELEGRAM_BOT_TOKEN=`, which loads as "".
    const err = errorFor({ ...validEnv, TELEGRAM_BOT_TOKEN: "" });
    expect(err.message).toContain("TELEGRAM_BOT_TOKEN");
    expect(err.message).toContain("required");
  });

  it("reports every problem at once, not just the first", () => {
    const err = errorFor({});
    expect(err.message).toContain("TELEGRAM_BOT_TOKEN");
    expect(err.message).toContain("DATABASE_URL");
    expect(err.message).toContain("OWNER_TELEGRAM_ID");
  });

  it.each(["@louie", "-123", "12.5", "0"])("rejects %j as an owner Telegram ID", (value) => {
    const err = errorFor({ ...validEnv, OWNER_TELEGRAM_ID: value });
    expect(err.message).toContain("OWNER_TELEGRAM_ID");
  });

  it("rejects a malformed Telegram token", () => {
    const err = errorFor({ ...validEnv, TELEGRAM_BOT_TOKEN: "not-a-token" });
    expect(err.message).toContain("TELEGRAM_BOT_TOKEN");
  });

  it("rejects a non-Postgres database URL", () => {
    const err = errorFor({ ...validEnv, DATABASE_URL: "mysql://u:p@localhost/db" });
    expect(err.message).toContain("DATABASE_URL");
  });

  it("rejects an unknown log level", () => {
    const err = errorFor({ ...validEnv, LOG_LEVEL: "verbose" });
    expect(err.message).toContain("LOG_LEVEL");
  });

  it("never echoes secret values in the error", () => {
    const err = errorFor({ ...validEnv, TELEGRAM_BOT_TOKEN: "secret-value-123" });
    expect(err.message).not.toContain("secret-value-123");
  });
});

function errorFor(env: Record<string, string | undefined>): ConfigError {
  try {
    parseConfig(env);
  } catch (err) {
    if (err instanceof ConfigError) return err;
    throw err;
  }
  throw new Error("expected parseConfig to throw");
}
