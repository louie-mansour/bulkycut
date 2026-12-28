import { and, desc, eq, gte, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { incomingMessages, type EntryJson, type ReplyJson } from "../db/schema.js";
import type { ExchangeEntry, ExchangeReply } from "../service/agent.js";
import type { IncomingMessageRepository, RepliedMessage, StoredMessage } from "../service/repositories.js";

export function createIncomingMessageRepository(db: Db): IncomingMessageRepository {
  return {
    async find(userId, telegramMessageId) {
      const [row] = await db
        .select(storedMessageColumns)
        .from(incomingMessages)
        .where(and(eq(incomingMessages.userId, userId), eq(incomingMessages.telegramMessageId, telegramMessageId)));
      return row && storedMessageFrom(row);
    },
    async findRecentReplied(userId, since, limit) {
      const rows = await db
        .select(storedMessageColumns)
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
      return rows.map(storedMessageFrom) as RepliedMessage[];
    },
    async create(message) {
      const [row] = await db
        .insert(incomingMessages)
        .values(message)
        .onConflictDoNothing({ target: [incomingMessages.userId, incomingMessages.telegramMessageId] })
        .returning(storedMessageColumns);
      return row && storedMessageFrom(row);
    },
    async updateReply(id, reply) {
      await db.update(incomingMessages).set({ reply: replyJsonFrom(reply) }).where(eq(incomingMessages.id, id));
    },
  };
}

const storedMessageColumns = {
  id: incomingMessages.id,
  text: incomingMessages.text,
  reply: incomingMessages.reply,
  createdAt: incomingMessages.createdAt,
};

type StoredMessageRow = Pick<typeof incomingMessages.$inferSelect, keyof typeof storedMessageColumns>;

function storedMessageFrom(row: StoredMessageRow): StoredMessage {
  return {
    id: row.id,
    text: row.text ?? undefined,
    reply: row.reply ? exchangeReplyFrom(row.reply) : undefined,
    createdAt: row.createdAt,
  };
}

function exchangeReplyFrom({ logged, weighIn, setup, correction, summary, text }: ReplyJson): ExchangeReply {
  return {
    logged: logged.map(exchangeEntryFrom),
    ...(weighIn && { weighIn }),
    ...(summary && { summary }),
    ...(setup && { setup }),
    ...(correction && {
      correction: {
        edited: correction.edited.map(exchangeEntryFrom),
        deleted: correction.deleted.map(exchangeEntryFrom),
        ...(correction.candidates && {
          candidates: correction.candidates.map((entry) => ({ ...exchangeEntryFrom(entry), id: entry.id })),
        }),
      },
    }),
    text,
  };
}

function exchangeEntryFrom(entry: EntryJson): ExchangeEntry {
  return { ...entry, assumptions: entry.assumptions ?? undefined };
}

function replyJsonFrom({ logged, weighIn, setup, correction, summary, text }: ExchangeReply): ReplyJson {
  return {
    ...(weighIn && { weighIn }),
    ...(summary && { summary }),
    ...(setup && { setup }),
    ...(correction && {
      correction: {
        edited: correction.edited.map(entryJsonFrom),
        deleted: correction.deleted.map(entryJsonFrom),
        ...(correction.candidates && {
          candidates: correction.candidates.map((entry) => ({ ...entryJsonFrom(entry), id: entry.id })),
        }),
      },
    }),
    logged: logged.map(entryJsonFrom),
    text,
  };
}

// The entry can carry more fields at runtime than its type shows, so they're picked rather than spread into the JSON.
function entryJsonFrom(entry: ExchangeEntry): EntryJson {
  return {
    logDate: entry.logDate,
    mealType: entry.mealType,
    foodName: entry.foodName,
    quantity: entry.quantity,
    unit: entry.unit,
    grams: entry.grams,
    calories: entry.calories,
    assumptions: entry.assumptions ?? null,
  };
}
