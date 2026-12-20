import type { Db } from "../db/client.js";
import { incomingMessages } from "../db/schema.js";

export type IncomingMessageRecord = typeof incomingMessages.$inferSelect;

export type NewIncomingMessageRecord = Pick<
  typeof incomingMessages.$inferInsert,
  "userId" | "telegramUpdateId" | "telegramMessageId"
>;

export type IncomingMessageRepository = {
  create(values: NewIncomingMessageRecord): Promise<IncomingMessageRecord | undefined>;
};

export function createIncomingMessageRepository(db: Db): IncomingMessageRepository {
  return {
    async create(values) {
      const [record] = await db
        .insert(incomingMessages)
        .values(values)
        .onConflictDoNothing({ target: [incomingMessages.userId, incomingMessages.telegramMessageId] })
        .returning();
      return record;
    },
  };
}
