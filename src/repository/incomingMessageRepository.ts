import { and, desc, eq, gte, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { incomingMessages, type ReplyJson } from "../db/schema.js";

export type IncomingMessageRecord = Pick<
  typeof incomingMessages.$inferSelect,
  "id" | "text" | "reply" | "createdAt"
>;

export type NewIncomingMessageRecord = Pick<
  typeof incomingMessages.$inferInsert,
  "userId" | "telegramUpdateId" | "telegramMessageId"
> & { inputType: "voice" | "text"; text: string };

export type ReplyRecord = ReplyJson;

export type RepliedIncomingMessageRecord = IncomingMessageRecord & { text: string; reply: ReplyRecord };

export type IncomingMessageRepository = {
  find(userId: number, telegramMessageId: number): Promise<IncomingMessageRecord | undefined>;
  findRecentReplied(userId: number, since: Date, limit: number): Promise<RepliedIncomingMessageRecord[]>;
  create(values: NewIncomingMessageRecord): Promise<IncomingMessageRecord | undefined>;
  updateReply(id: number, reply: ReplyRecord): Promise<void>;
};

export function createIncomingMessageRepository(db: Db): IncomingMessageRepository {
  return {
    async find(userId, telegramMessageId) {
      const [record] = await db
        .select(recordColumns)
        .from(incomingMessages)
        .where(and(eq(incomingMessages.userId, userId), eq(incomingMessages.telegramMessageId, telegramMessageId)));
      return record;
    },
    async findRecentReplied(userId, since, limit) {
      const records = await db
        .select(recordColumns)
        .from(incomingMessages)
        .where(
          and(
            eq(incomingMessages.userId, userId),
            gte(incomingMessages.createdAt, since),
            isNotNull(incomingMessages.text),
            isNotNull(incomingMessages.reply),
          ),
        )
        .orderBy(desc(incomingMessages.createdAt), desc(incomingMessages.id))
        .limit(limit);
      return records as RepliedIncomingMessageRecord[];
    },
    async create(values) {
      const [record] = await db
        .insert(incomingMessages)
        .values(values)
        .onConflictDoNothing({ target: [incomingMessages.userId, incomingMessages.telegramMessageId] })
        .returning(recordColumns);
      return record;
    },
    async updateReply(id, reply) {
      await db.update(incomingMessages).set({ reply }).where(eq(incomingMessages.id, id));
    },
  };
}

const recordColumns = {
  id: incomingMessages.id,
  text: incomingMessages.text,
  reply: incomingMessages.reply,
  createdAt: incomingMessages.createdAt,
};
