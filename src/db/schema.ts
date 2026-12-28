import { bigint, date, doublePrecision, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";
import { GRAMS_SOURCES } from "../model/foodEntry.js";
import { MEAL_TYPES, type MealType } from "../model/mealType.js";
import { ACTIVITY_LEVELS, GOALS, SEXES, WEEKDAYS, type ProfileField } from "../model/profile.js";
import type { SummaryRequest } from "../model/summary.js";
import { TARGET_SOURCES } from "../model/targets.js";

export const sex = pgEnum("sex", SEXES);

export const activityLevel = pgEnum("activity_level", ACTIVITY_LEVELS);

export const goal = pgEnum("goal", GOALS);

export const weekday = pgEnum("weekday", WEEKDAYS);

// Profile columns are null until the user gives them.
export const users = pgTable("users", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  // Telegram user IDs can exceed 2^31, so int4 would overflow.
  telegramUserId: bigint("telegram_user_id", { mode: "number" }).notNull().unique(),
  timeZone: text("timezone"),
  sex: sex("sex"),
  birthDate: date("birth_date", { mode: "string" }),
  heightCm: doublePrecision("height_cm"),
  activityLevel: activityLevel("activity_level"),
  goal: goal("goal"),
  targetRatePctPerWeek: doublePrecision("target_rate_pct_per_week"),
  // HH:MM as text, because Postgres would return a time column as HH:MM:SS.
  eodSummaryTime: text("eod_summary_time"),
  checkinWeekday: weekday("checkin_weekday"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inputType = pgEnum("input_type", ["voice", "text"]);

export const incomingMessages = pgTable(
  "incoming_messages",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    telegramUpdateId: integer("telegram_update_id").notNull(),
    telegramMessageId: integer("telegram_message_id").notNull(),
    // Null only for messages stored before M2.1, whose type wasn't recorded.
    inputType: inputType("input_type"),
    text: text("text"),
    // Structured rather than as sent, so the agent reads its past replies without Telegram markup.
    reply: jsonb("reply").$type<ReplyJson>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Dedupes on message_id, not update_id (FR-5): after a week with no updates, Telegram picks the
    // next update_id at random, so it can repeat. A message_id never repeats within a chat, and each
    // user has one chat with the bot.
    unique().on(table.userId, table.telegramMessageId),
  ],
);

export const mealType = pgEnum("meal_type", MEAL_TYPES);

export const gramsSource = pgEnum("grams_source", GRAMS_SOURCES);

// description and source are added by the milestones that first fill them.
export const foodEntries = pgTable(
  "food_entries",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    incomingMessageId: integer("incoming_message_id")
      .notNull()
      .references(() => incomingMessages.id),
    logDate: date("log_date", { mode: "string" }).notNull(),
    eatenAt: timestamp("eaten_at", { withTimezone: true }).notNull(),
    mealType: mealType("meal_type").notNull(),
    foodName: text("food_name").notNull(),
    quantity: doublePrecision("quantity").notNull(),
    unit: text("unit").notNull(),
    grams: doublePrecision("grams").notNull(),
    gramsSource: gramsSource("grams_source").notNull(),
    caloriesPer100g: doublePrecision("calories_per_100g").notNull(),
    proteinPer100g: doublePrecision("protein_per_100g").notNull(),
    carbsPer100g: doublePrecision("carbs_per_100g").notNull(),
    fatPer100g: doublePrecision("fat_per_100g").notNull(),
    alcoholPer100g: doublePrecision("alcohol_per_100g").notNull(),
    calories: doublePrecision("calories").notNull(),
    proteinG: doublePrecision("protein_g").notNull(),
    carbsG: doublePrecision("carbs_g").notNull(),
    fatG: doublePrecision("fat_g").notNull(),
    alcoholG: doublePrecision("alcohol_g").notNull(),
    assumptions: text("assumptions"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index().on(table.userId, table.logDate)],
);

export const weighIns = pgTable(
  "weigh_ins",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    logDate: date("log_date", { mode: "string" }).notNull(),
    weightLb: doublePrecision("weight_lb").notNull(),
    measuredAt: timestamp("measured_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.userId, table.logDate)],
);

export const targetSource = pgEnum("target_source", TARGET_SOURCES);

// Append-only: a change is a new row, so past days keep the targets they had. reason is added by the
// milestone that first fills it.
export const targets = pgTable(
  "targets",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    calories: doublePrecision("calories").notNull(),
    proteinG: doublePrecision("protein_g").notNull(),
    carbsG: doublePrecision("carbs_g").notNull(),
    fatG: doublePrecision("fat_g").notNull(),
    source: targetSource("source").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Not unique: targets can change twice in a day.
  (table) => [index().on(table.userId, table.effectiveFrom)],
);

export type ReplyJson = {
  text: string;
  // Only in replies to a weigh-in.
  weighIn?: { weightLb: number };
  // Missing from replies stored before M3.3, and from replies that aren't about the profile.
  setup?: { saved: ProfileField[]; asked: ProfileField[] };
  // Only in replies to a correction.
  correction?: { edited: EntryJson[]; deleted: EntryJson[]; candidates?: (EntryJson & { id: number })[] };
  // Only in replies to a question about the user's data.
  summary?: SummaryRequest;
  logged: EntryJson[];
};

export type EntryJson = {
  logDate: string;
  mealType: MealType;
  foodName: string;
  quantity: number;
  unit: string;
  grams: number;
  calories: number;
  assumptions: string | null;
};
