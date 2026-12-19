import { drizzle } from "drizzle-orm/postgres-js";
import type { PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";
import type { PgDatabase } from "drizzle-orm/pg-core";
import postgres from "postgres";
import * as schema from "./schema.js";

// The base class, not drizzle()'s return type, so a transaction can be passed wherever a Db is expected.
export type Db = PgDatabase<PostgresJsQueryResultHKT, typeof schema>;

export function createDb(url: string) {
  const sql = postgres(url);
  return { db: drizzle(sql, { schema }), sql };
}
