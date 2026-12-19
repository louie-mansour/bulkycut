import type { Db } from "../db/client.js";
import { users } from "../db/schema.js";

export type User = typeof users.$inferSelect;

export type UserRepository = {
  findOrCreate(telegramUserId: number): Promise<User>;
};

export function createUserRepository(db: Db): UserRepository {
  return {
    async findOrCreate(telegramUserId) {
      // A no-op update instead of `onConflictDoNothing`, which returns no row when the user exists.
      const [user] = await db
        .insert(users)
        .values({ telegramUserId })
        .onConflictDoUpdate({ target: users.telegramUserId, set: { telegramUserId } })
        .returning();
      return user!;
    },
  };
}
