import { asc, desc, eq } from "drizzle-orm";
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
        .select(WEIGH_IN_COLUMNS)
        .from(weighIns)
        .where(eq(weighIns.userId, userId))
        .orderBy(desc(weighIns.measuredAt), desc(weighIns.id))
        .limit(1);
      return row;
    },

    async findAll(userId) {
      return await db
        .select(WEIGH_IN_COLUMNS)
        .from(weighIns)
        .where(eq(weighIns.userId, userId))
        .orderBy(asc(weighIns.logDate));
    },
  };
}

const WEIGH_IN_COLUMNS = {
  userId: weighIns.userId,
  logDate: weighIns.logDate,
  weightLb: weighIns.weightLb,
  measuredAt: weighIns.measuredAt,
};
