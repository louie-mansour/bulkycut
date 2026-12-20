import { bigint, integer, pgTable, timestamp } from "drizzle-orm/pg-core";

// Profile columns (timezone, sex, goal, …) are added by M3.2's migration.
export const users = pgTable("users", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  // Telegram user IDs can exceed 2^31, so int4 would overflow.
  telegramUserId: bigint("telegram_user_id", { mode: "number" }).notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// input_type and transcript are added by M2.1's migration, reply_text by M1.7's.
export const incomingMessages = pgTable("incoming_messages", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  // Unique so a resent update can't be processed twice (FR-5).
  telegramUpdateId: integer("telegram_update_id").notNull().unique(),
  telegramMessageId: integer("telegram_message_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
