import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig } from "./config.js";

const validEnv = {
  TELEGRAM_BOT_TOKEN: "123456:ABC-def_ghi",
  DATABASE_URL: "postgres://bulky:bulky@localhost:5433/bulky_cut",
  OWNER_TELEGRAM_ID: "987654321",
  GROQ_API_KEY: "gsk_abc123",
  ANTHROPIC_API_KEY: "sk-ant-api03-abc_123",
};

describe("parseConfig", () => {
  it("returns typed config from a valid environment", () => {
    expect(parseConfig(validEnv)).toEqual({
      telegramBotToken: "123456:ABC-def_ghi",
      databaseUrl: "postgres://bulky:bulky@localhost:5433/bulky_cut",
      ownerTelegramId: 987654321,
      groqApiKey: "gsk_abc123",
      sttModel: "whisper-large-v3-turbo",
      sttLanguage: "en",
      maxVoiceNoteSeconds: 120,
      anthropicApiKey: "sk-ant-api03-abc_123",
      llmModel: "claude-haiku-5-5",
      llmEffort: "low",
      retryLeftOutFoods: true,
      defaultTimeZone: "UTC",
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
    expect(err.message).toContain("GROQ_API_KEY");
    expect(err.message).toContain("ANTHROPIC_API_KEY");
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

  it("rejects a malformed Groq API key", () => {
    const err = errorFor({ ...validEnv, GROQ_API_KEY: "sk-openai-key" });
    expect(err.message).toContain("GROQ_API_KEY");
  });

  it("accepts an explicit STT model, language and voice note limit", () => {
    const config = parseConfig({
      ...validEnv,
      STT_MODEL: "whisper-large-v3",
      STT_LANGUAGE: "fr",
      MAX_VOICE_NOTE_SECONDS: "60",
    });
    expect(config).toMatchObject({ sttModel: "whisper-large-v3", sttLanguage: "fr", maxVoiceNoteSeconds: 60 });
  });

  it("rejects a language that isn't a two-letter code", () => {
    const err = errorFor({ ...validEnv, STT_LANGUAGE: "English" });
    expect(err.message).toContain("STT_LANGUAGE");
  });

  it.each(["0", "-5", "1.5", "two minutes"])("rejects %j as a voice note limit", (value) => {
    const err = errorFor({ ...validEnv, MAX_VOICE_NOTE_SECONDS: value });
    expect(err.message).toContain("MAX_VOICE_NOTE_SECONDS");
  });

  it("rejects a malformed Anthropic API key", () => {
    const err = errorFor({ ...validEnv, ANTHROPIC_API_KEY: "gsk_wrong_vendor" });
    expect(err.message).toContain("ANTHROPIC_API_KEY");
  });

  it("accepts an explicit LLM model and effort", () => {
    const config = parseConfig({ ...validEnv, LLM_MODEL: "claude-sonnet-5-5", LLM_EFFORT: "medium" });
    expect(config).toMatchObject({ llmModel: "claude-sonnet-5-5", llmEffort: "medium" });
  });

  it("rejects a model that isn't a Claude model ID", () => {
    const err = errorFor({ ...validEnv, LLM_MODEL: "gpt-5" });
    expect(err.message).toContain("LLM_MODEL");
  });

  it("rejects an unknown effort", () => {
    const err = errorFor({ ...validEnv, LLM_EFFORT: "minimal" });
    expect(err.message).toContain("LLM_EFFORT");
  });

  it.each([
    ["true", true],
    ["false", false],
  ])("reads RETRY_LEFT_OUT_FOODS=%s as a boolean", (value, expected) => {
    expect(parseConfig({ ...validEnv, RETRY_LEFT_OUT_FOODS: value }).retryLeftOutFoods).toBe(expected);
  });

  it("rejects a RETRY_LEFT_OUT_FOODS that isn't true or false", () => {
    const err = errorFor({ ...validEnv, RETRY_LEFT_OUT_FOODS: "off" });
    expect(err.message).toContain("RETRY_LEFT_OUT_FOODS");
  });

  it("accepts an IANA default timezone", () => {
    expect(parseConfig({ ...validEnv, DEFAULT_TIMEZONE: "Europe/London" }).defaultTimeZone).toBe("Europe/London");
  });

  it("rejects a default timezone that isn't an IANA name", () => {
    const err = errorFor({ ...validEnv, DEFAULT_TIMEZONE: "Mars/Olympus" });
    expect(err.message).toContain("DEFAULT_TIMEZONE");
  });

  it("rejects an unknown log level", () => {
    const err = errorFor({ ...validEnv, LOG_LEVEL: "verbose" });
    expect(err.message).toContain("LOG_LEVEL");
  });

  it("never echoes secret values in the error", () => {
    const err = errorFor({ ...validEnv, TELEGRAM_BOT_TOKEN: "secret-value-123" });
    expect(err.message).not.toContain("secret-value-123");
  });

  it("never echoes the Groq API key in the error", () => {
    const err = errorFor({ ...validEnv, GROQ_API_KEY: "not-a-groq-secret" });
    expect(err.message).not.toContain("not-a-groq-secret");
  });

  it("never echoes the Anthropic API key in the error", () => {
    const err = errorFor({ ...validEnv, ANTHROPIC_API_KEY: "not-an-anthropic-secret" });
    expect(err.message).not.toContain("not-an-anthropic-secret");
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
