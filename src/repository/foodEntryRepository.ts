import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { foodEntries } from "../db/schema.js";
import type { FoodEntryRepository, NewFoodEntry, StoredFoodEntry } from "../service/repositories.js";

export function createFoodEntryRepository(db: Db): FoodEntryRepository {
  return {
    async create(entries) {
      if (entries.length === 0) return [];
      const rows = await db.insert(foodEntries).values(entries.map(newRowFrom)).returning();
      return rows.map(storedFoodEntryFrom);
    },

    async find(userId, id) {
      const [row] = await db
        .select()
        .from(foodEntries)
        .where(and(eq(foodEntries.userId, userId), eq(foodEntries.id, id), isNull(foodEntries.deletedAt)));
      return row && storedFoodEntryFrom(row);
    },

    async findByLogDates(userId, logDates) {
      if (logDates.length === 0) return [];
      const rows = await db
        .select()
        .from(foodEntries)
        .where(
          and(eq(foodEntries.userId, userId), inArray(foodEntries.logDate, logDates), isNull(foodEntries.deletedAt)),
        )
        .orderBy(asc(foodEntries.id));
      return rows.map(storedFoodEntryFrom);
    },

    async update(entry) {
      await db
        .update(foodEntries)
        .set({ ...newRowFrom(entry), updatedAt: new Date() })
        .where(eq(foodEntries.id, entry.id));
    },

    async delete(id) {
      const now = new Date();
      await db.update(foodEntries).set({ deletedAt: now, updatedAt: now }).where(eq(foodEntries.id, id));
    },
  };
}

function newRowFrom(entry: NewFoodEntry): typeof foodEntries.$inferInsert {
  return {
    userId: entry.userId,
    incomingMessageId: entry.incomingMessageId,
    logDate: entry.logDate,
    eatenAt: entry.eatenAt,
    mealType: entry.mealType,
    foodName: entry.foodName,
    quantity: entry.quantity,
    unit: entry.unit,
    grams: entry.grams,
    gramsSource: entry.gramsSource,
    caloriesPer100g: entry.per100g.calories,
    proteinPer100g: entry.per100g.proteinG,
    carbsPer100g: entry.per100g.carbsG,
    fatPer100g: entry.per100g.fatG,
    alcoholPer100g: entry.per100g.alcoholG,
    calories: entry.calories,
    proteinG: entry.proteinG,
    carbsG: entry.carbsG,
    fatG: entry.fatG,
    alcoholG: entry.alcoholG,
    assumptions: entry.assumptions ?? null,
  };
}

function storedFoodEntryFrom(row: typeof foodEntries.$inferSelect): StoredFoodEntry {
  return {
    id: row.id,
    userId: row.userId,
    incomingMessageId: row.incomingMessageId,
    logDate: row.logDate,
    eatenAt: row.eatenAt,
    mealType: row.mealType,
    foodName: row.foodName,
    quantity: row.quantity,
    unit: row.unit,
    grams: row.grams,
    gramsSource: row.gramsSource,
    per100g: {
      calories: row.caloriesPer100g,
      proteinG: row.proteinPer100g,
      carbsG: row.carbsPer100g,
      fatG: row.fatPer100g,
      alcoholG: row.alcoholPer100g,
    },
    calories: row.calories,
    proteinG: row.proteinG,
    carbsG: row.carbsG,
    fatG: row.fatG,
    alcoholG: row.alcoholG,
    assumptions: row.assumptions ?? undefined,
  };
}
