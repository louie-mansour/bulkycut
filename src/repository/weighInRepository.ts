import { desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { weighIns } from "../db/schema.js";
import type { WeighInRepository } from "../service/repositories.js";

export function createWeighInRepository(db: Db): WeighInRepository {
  return {
    async upsert({ userId, logDate, weightLb, measuredAt }) {
      await db
        .insert(weighIns)
        .values({ userId, logDate, weightLb, measuredAt })
        .onConflictDoUpdate({ target: [weighIns.userId, weighIns.logDate], set: { weightLb, measuredAt } });
    },

    async findLatest(userId) {
      const [row] = await db
        .select({
          userId: weighIns.userId,
          logDate: weighIns.logDate,
          weightLb: weighIns.weightLb,
          measuredAt: weighIns.measuredAt,
        })
        .from(weighIns)
        .where(eq(weighIns.userId, userId))
        .orderBy(desc(weighIns.measuredAt), desc(weighIns.id))
        .limit(1);
      return row;
    },
  };
}
