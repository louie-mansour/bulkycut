import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { users } from "../db/schema.js";
import type { User, UserRepository } from "../service/repositories.js";

export function createUserRepository(db: Db): UserRepository {
  return {
    async findOrCreate(telegramUserId) {
      const [row] = await db
        .insert(users)
        .values({ telegramUserId })
        .onConflictDoUpdate({ target: users.telegramUserId, set: { telegramUserId } })
        .returning();
      return userFrom(row!);
    },

    async updateProfile(id, changes) {
      await db
        .update(users)
        .set({
          sex: changes.sex,
          birthDate: changes.birthDate,
          heightCm: changes.heightCm,
          activityLevel: changes.activityLevel,
          goal: changes.goal,
          targetRatePctPerWeek: changes.targetRatePctPerWeek,
          timeZone: changes.timeZone,
          eodSummaryTime: changes.eodSummaryTime,
          checkinWeekday: changes.checkinWeekday,
          updatedAt: new Date(),
        })
        .where(eq(users.id, id));
    },
  };
}

function userFrom(row: typeof users.$inferSelect): User {
  return {
    id: row.id,
    telegramUserId: row.telegramUserId,
    profile: {
      sex: row.sex ?? undefined,
      birthDate: row.birthDate ?? undefined,
      heightCm: row.heightCm ?? undefined,
      activityLevel: row.activityLevel ?? undefined,
      goal: row.goal ?? undefined,
      targetRatePctPerWeek: row.targetRatePctPerWeek ?? undefined,
      timeZone: row.timeZone ?? undefined,
      eodSummaryTime: row.eodSummaryTime ?? undefined,
      checkinWeekday: row.checkinWeekday ?? undefined,
    },
  };
}
