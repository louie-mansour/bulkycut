import { z } from "zod";

export type Config = {
  telegramBotToken: string;
  databaseUrl: string;
  ownerTelegramId: number;
  groqApiKey: string;
  sttModel: string;
  sttLanguage: string;
  maxVoiceNoteSeconds: number;
  anthropicApiKey: string;
  llmModel: string;
  llmEffort: LlmEffort;
  retryLeftOutFoods: boolean;
  defaultTimeZone: string;
  logLevel: z.infer<typeof envSchema>["LOG_LEVEL"];
};

export type LlmEffort = z.infer<typeof envSchema>["LLM_EFFORT"];

export function parseConfig(env: Record<string, string | undefined>): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const lines = result.error.issues.map((issue) => `  - ${issue.path.join(".")} ${issue.message}`);
    throw new ConfigError(
      `Invalid environment configuration:\n${lines.join("\n")}\nSee .env.example for every variable.`,
    );
  }
  const { data } = result;
  return {
    telegramBotToken: data.TELEGRAM_BOT_TOKEN,
    databaseUrl: data.DATABASE_URL,
    ownerTelegramId: data.OWNER_TELEGRAM_ID,
    groqApiKey: data.GROQ_API_KEY,
    sttModel: data.STT_MODEL,
    sttLanguage: data.STT_LANGUAGE,
    maxVoiceNoteSeconds: data.MAX_VOICE_NOTE_SECONDS,
    anthropicApiKey: data.ANTHROPIC_API_KEY,
    llmModel: data.LLM_MODEL,
    llmEffort: data.LLM_EFFORT,
    retryLeftOutFoods: data.RETRY_LEFT_OUT_FOODS,
    defaultTimeZone: data.DEFAULT_TIMEZONE,
    logLevel: data.LOG_LEVEL,
  };
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

const envSchema = z.object({
  TELEGRAM_BOT_TOKEN: unsetIfEmpty(
    requiredString().regex(/^\d+:[\w-]+$/, {
      error: "must look like a @BotFather token (<digits>:<letters>)",
    }),
  ),
  DATABASE_URL: unsetIfEmpty(
    requiredString().regex(/^postgres(ql)?:\/\/.+/, {
      error: "must be a postgres:// or postgresql:// URL",
    }),
  ),
  OWNER_TELEGRAM_ID: unsetIfEmpty(
    requiredString()
      .regex(/^[1-9]\d*$/, {
        error: "must be your numeric Telegram user ID (message @userinfobot to find it)",
      })
      .transform(Number),
  ),
  GROQ_API_KEY: unsetIfEmpty(
    requiredString().regex(/^gsk_\w+$/, { error: "must be a Groq API key (gsk_…) from console.groq.com/keys" }),
  ),
  STT_MODEL: unsetIfEmpty(z.string().default("whisper-large-v3-turbo")),
  STT_LANGUAGE: unsetIfEmpty(
    z
      .string()
      .regex(/^[a-z]{2}$/, { error: "must be a two-letter ISO-639-1 language code, such as en" })
      .default("en"),
  ),
  MAX_VOICE_NOTE_SECONDS: unsetIfEmpty(
    z
      .string()
      .regex(/^[1-9]\d*$/, { error: "must be a whole number of seconds" })
      .transform(Number)
      .default(120),
  ),
  ANTHROPIC_API_KEY: unsetIfEmpty(
    requiredString().regex(/^sk-ant-[\w-]+$/, {
      error: "must be an Anthropic API key (sk-ant-…) from platform.claude.com",
    }),
  ),
  LLM_MODEL: unsetIfEmpty(
    z
      .string()
      .regex(/^claude-[a-z0-9-]+$/, { error: "must be a Claude model ID, such as claude-haiku-5-5" })
      .default("claude-haiku-5-5"),
  ),
  LLM_EFFORT: unsetIfEmpty(
    z
      .enum(["low", "medium", "high", "xhigh", "max"], { error: "must be one of low, medium, high, xhigh, max" })
      .default("low"),
  ),
  RETRY_LEFT_OUT_FOODS: unsetIfEmpty(
    z
      .enum(["true", "false"], { error: "must be true or false" })
      .transform((value) => value === "true")
      .default(true),
  ),
  // Sets log_date until onboarding (M3) stores the user's own timezone.
  DEFAULT_TIMEZONE: unsetIfEmpty(
    z
      .string()
      .refine(isTimeZone, { error: "must be an IANA timezone name, such as Europe/London or UTC" })
      .default("UTC"),
  ),
  LOG_LEVEL: unsetIfEmpty(
    z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"], {
        error: "must be one of fatal, error, warn, info, debug, trace, silent",
      })
      .default("info"),
  ),
});

function unsetIfEmpty<T extends z.ZodType>(schema: T) {
  return z.preprocess(emptyToUndefined, schema);
}

function requiredString() {
  return z.string({
    error: (issue) => (issue.input === undefined ? "is required" : "must be a string"),
  });
}

function isTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function emptyToUndefined(value: unknown) {
  return value === "" ? undefined : value;
}
