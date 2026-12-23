import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { incomingMessages } from "../db/schema.js";

export type IncomingMessageRecord = typeof incomingMessages.$inferSelect;

export type NewIncomingMessageRecord = Pick<
  typeof incomingMessages.$inferInsert,
  "userId" | "telegramUpdateId" | "telegramMessageId"
>;

export type IncomingMessageRepository = {
  find(userId: number, telegramMessageId: number): Promise<IncomingMessageRecord | undefined>;
  create(values: NewIncomingMessageRecord): Promise<IncomingMessageRecord | undefined>;
};

export function createIncomingMessageRepository(db: Db): IncomingMessageRepository {
  return {
    async find(userId, telegramMessageId) {
      const [record] = await db
        .select()
        .from(incomingMessages)
        .where(and(eq(incomingMessages.userId, userId), eq(incomingMessages.telegramMessageId, telegramMessageId)));
      return record;
    },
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
