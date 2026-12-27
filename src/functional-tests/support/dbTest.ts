import { inject, test } from "vitest";
import type { Sql } from "postgres";
import { createDb, type Db } from "../../db/client.js";

// Each test gets `db` with every table emptied first. Emptying before rather than after leaves a failed test's rows to inspect.
export const dbTest = test.extend<{ $test: { db: Db }; $file: { connection: ReturnType<typeof createDb> } }>({
  connection: [
    async ({}, use) => {
      const connection = createDb(inject("testDatabaseUrl"));
      await use(connection);
      await connection.sql.end();
    },
    { scope: "file" },
  ],

  db: async ({ connection }, use) => {
    await truncateAllTables(connection.sql);
    await use(connection.db);
  },
});

// Reads the table list from Postgres so new migrations need no change here. Drizzle's own history lives in the `drizzle` schema, out of reach.
async function truncateAllTables(sql: Sql) {
  const tables = await sql<{ tablename: string }[]>`select tablename from pg_tables where schemaname = 'public'`;
  if (tables.length === 0) return;
  await sql`truncate ${sql(tables.map((table) => table.tablename))} restart identity cascade`;
}
