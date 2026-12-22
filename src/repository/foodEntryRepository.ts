import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { foodEntries } from "../db/schema.js";

export type FoodEntryRecord = typeof foodEntries.$inferSelect;

export type NewFoodEntryRecord = Omit<typeof foodEntries.$inferInsert, "id" | "createdAt">;

export type FoodEntryRepository = {
  create(values: NewFoodEntryRecord[]): Promise<FoodEntryRecord[]>;
  findByLogDates(userId: number, logDates: string[]): Promise<FoodEntryRecord[]>;
};

export function createFoodEntryRepository(db: Db): FoodEntryRepository {
  return {
    async create(values) {
      if (values.length === 0) return [];
      return await db.insert(foodEntries).values(values).returning();
    },

    async findByLogDates(userId, logDates) {
      if (logDates.length === 0) return [];
      return await db
        .select()
        .from(foodEntries)
        .where(and(eq(foodEntries.userId, userId), inArray(foodEntries.logDate, logDates)))
        .orderBy(asc(foodEntries.id));
    },
  };
}
