import { bigint, integer, pgTable, timestamp } from "drizzle-orm/pg-core";

// Profile columns (timezone, sex, goal, …) are added by M3.2's migration.
export const users = pgTable("users", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  // Telegram user IDs can exceed 2^31, so int4 would overflow.
  telegramUserId: bigint("telegram_user_id", { mode: "number" }).notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
