import type { Db } from "../db/client.js";
import { users } from "../db/schema.js";
import type { UserRepository } from "../service/repositories.js";

export function createUserRepository(db: Db): UserRepository {
  return {
    async findOrCreate(telegramUserId) {
      const [user] = await db
        .insert(users)
        .values({ telegramUserId })
        .onConflictDoUpdate({ target: users.telegramUserId, set: { telegramUserId } })
        .returning({ id: users.id, telegramUserId: users.telegramUserId });
      return user!;
    },
  };
}
