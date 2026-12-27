import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    testDatabaseUrl: string;
  }
}

// A separate database on the docker-compose Postgres, so tests never touch dev data.
const DEFAULT_TEST_DATABASE_URL = "postgres://bulky:bulky@localhost:5433/bulky_cut_test";

export default async function setup(project: TestProject) {
  const url = process.env["TEST_DATABASE_URL"] ?? DEFAULT_TEST_DATABASE_URL;
  try {
    await createDatabaseIfMissing(url);
    await migrateDatabase(url);
  } catch (err) {
    throw new Error(`Could not prepare the test database at ${url} (is \`docker compose up\` running?)`, {
      cause: err,
    });
  }
  project.provide("testDatabaseUrl", url);
}

async function createDatabaseIfMissing(url: string) {
  const name = new URL(url).pathname.slice(1);
  // CREATE DATABASE can't target the database you're connected to, so connect to `postgres` instead.
  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";

  const sql = postgres(adminUrl.href, { onnotice: () => {} });
  try {
    const [existing] = await sql`select 1 from pg_database where datname = ${name}`;
    if (!existing) await sql`create database ${sql(name)}`;
  } finally {
    await sql.end();
  }
}

async function migrateDatabase(url: string) {
  // Silences the "already exists, skipping" notices that re-running migrations prints.
  const sql = postgres(url, { onnotice: () => {} });
  try {
    await migrate(drizzle(sql), { migrationsFolder: "drizzle" });
  } finally {
    await sql.end();
  }
}
