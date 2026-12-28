import { desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { targets } from "../db/schema.js";
import type { TargetsRepository } from "../service/repositories.js";

export function createTargetsRepository(db: Db): TargetsRepository {
  return {
    async create({ userId, effectiveFrom, calories, proteinG, carbsG, fatG, source }) {
      await db.insert(targets).values({ userId, effectiveFrom, calories, proteinG, carbsG, fatG, source });
    },

    async findAll(userId) {
      return await db
        .select({
          userId: targets.userId,
          effectiveFrom: targets.effectiveFrom,
          calories: targets.calories,
          proteinG: targets.proteinG,
          carbsG: targets.carbsG,
          fatG: targets.fatG,
          source: targets.source,
        })
        .from(targets)
        .where(eq(targets.userId, userId))
        .orderBy(desc(targets.effectiveFrom), desc(targets.id));
    },
  };
}
