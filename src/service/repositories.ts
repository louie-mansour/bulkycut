import type { FoodEntry } from "../model/foodEntry.js";
import type { Nutrition } from "../model/nutrition.js";
import type { Profile } from "../model/profile.js";
import type { Targets, TargetSource } from "../model/targets.js";
import type { ExchangeReply } from "./agent.js";

export type Repositories = {
  users: UserRepository;
  incomingMessages: IncomingMessageRepository;
  foodEntries: FoodEntryRepository;
  weighIns: WeighInRepository;
  targets: TargetsRepository;
};

// Commits if `work` resolves and rolls back if it throws.
export type Transaction = <T>(work: (repositories: Repositories) => Promise<T>) => Promise<T>;

export type UserRepository = {
  findOrCreate(telegramUserId: number): Promise<User>;
  // Leaves fields that are missing or undefined as they are.
  updateProfile(id: number, changes: UserProfile): Promise<void>;
};

export type User = {
  id: number;
  telegramUserId: number;
  profile: UserProfile;
};

// Weight is stored as weigh-ins.
export type UserProfile = Omit<Profile, "weightLb">;

export type WeighInRepository = {
  // Replaces the user's weigh-in for the same log_date, if there is one.
  upsert(weighIn: WeighIn): Promise<void>;
  // By when it was measured, not by log_date: a timezone change can leave an older weigh-in with a later log_date.
  findLatest(userId: number): Promise<WeighIn | undefined>;
  // Earliest log_date first.
  findAll(userId: number): Promise<WeighIn[]>;
};

export type WeighIn = {
  userId: number;
  logDate: string;
  weightLb: number;
  measuredAt: Date;
};

export type TargetsRepository = {
  create(targets: DatedTargets): Promise<void>;
  // Latest effectiveFrom first, and for the same date the last one created first.
  findAll(userId: number): Promise<DatedTargets[]>;
};

export type DatedTargets = Targets & {
  userId: number;
  // A log_date. They apply from this day until later ones do.
  effectiveFrom: string;
  source: TargetSource;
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
  // Neither finds deleted entries.
  find(userId: number, id: number): Promise<StoredFoodEntry | undefined>;
  findByLogDates(userId: number, logDates: string[]): Promise<StoredFoodEntry[]>;
  update(entry: StoredFoodEntry): Promise<void>;
  // Marks the entry deleted, keeping its row.
  delete(id: number): Promise<void>;
};

// The top-level nutrition is for the whole portion.
export type NewFoodEntry = FoodEntry &
  Nutrition & {
    userId: number;
    incomingMessageId: number;
    eatenAt: Date;
  };

export type StoredFoodEntry = NewFoodEntry & { id: number };
