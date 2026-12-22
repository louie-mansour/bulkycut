import type { Db } from "../db/client.js";
import { createFoodEntryRepository, type FoodEntryRepository } from "./foodEntryRepository.js";
import { createIncomingMessageRepository, type IncomingMessageRepository } from "./incomingMessageRepository.js";
import { createUserRepository, type UserRepository } from "./userRepository.js";

export type Repositories = {
  users: UserRepository;
  incomingMessages: IncomingMessageRepository;
  foodEntries: FoodEntryRepository;
};

// Commits if `work` resolves and rolls back if it throws.
export type Transaction = <T>(work: (repositories: Repositories) => Promise<T>) => Promise<T>;

export function createTransaction(db: Db): Transaction {
  return (work) => db.transaction((tx) => work(createRepositories(tx)));
}

export function createRepositories(db: Db): Repositories {
  return {
    users: createUserRepository(db),
    incomingMessages: createIncomingMessageRepository(db),
    foodEntries: createFoodEntryRepository(db),
  };
}
