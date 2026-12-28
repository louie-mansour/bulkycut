import type { Db } from "../db/client.js";
import type { Repositories, Transaction } from "../service/repositories.js";
import { createFoodEntryRepository } from "./foodEntryRepository.js";
import { createIncomingMessageRepository } from "./incomingMessageRepository.js";
import { createUserRepository } from "./userRepository.js";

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
