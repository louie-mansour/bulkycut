import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// drizzle-kit doesn't read .env itself; locally we load it, on Railway the vars are already set.
if (existsSync(".env")) process.loadEnvFile(".env");

const url = process.env["DATABASE_URL"];
if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url },
});
