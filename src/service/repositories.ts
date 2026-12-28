import type { FoodEntry } from "../model/foodEntry.js";
import type { Nutrition } from "../model/nutrition.js";
import type { ExchangeReply } from "./agent.js";

export type Repositories = {
  users: UserRepository;
  incomingMessages: IncomingMessageRepository;
  foodEntries: FoodEntryRepository;
};

// Commits if `work` resolves and rolls back if it throws.
export type Transaction = <T>(work: (repositories: Repositories) => Promise<T>) => Promise<T>;

export type UserRepository = {
  findOrCreate(telegramUserId: number): Promise<User>;
};

export type User = {
  id: number;
  telegramUserId: number;
};

export type IncomingMessageRepository = {
  find(userId: number, telegramMessageId: number): Promise<StoredMessage | undefined>;
  // Newest first.
  findRecentReplied(userId: number, since: Date, limit: number): Promise<RepliedMessage[]>;
  // Undefined if the user's message was already stored.
  create(message: NewMessage): Promise<StoredMessage | undefined>;
  updateReply(id: number, reply: ExchangeReply): Promise<void>;
};

export type NewMessage = {
  userId: number;
  telegramUpdateId: number;
  telegramMessageId: number;
  inputType: "voice" | "text";
  text: string;
};

export type StoredMessage = {
  id: number;
  text: string | undefined;
  reply: ExchangeReply | undefined;
  createdAt: Date;
};

export type RepliedMessage = StoredMessage & { text: string; reply: ExchangeReply };

export type FoodEntryRepository = {
  create(entries: NewFoodEntry[]): Promise<StoredFoodEntry[]>;
  findByLogDates(userId: number, logDates: string[]): Promise<StoredFoodEntry[]>;
};

// The top-level nutrition is for the whole portion.
export type NewFoodEntry = FoodEntry &
  Nutrition & {
    userId: number;
    incomingMessageId: number;
    eatenAt: Date;
  };

export type StoredFoodEntry = NewFoodEntry & { id: number };
