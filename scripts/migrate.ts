/** Applies pending migrations during a deployment. Without a database it does nothing. */
import { drizzle } from "drizzle-orm/neon-http";
import { migrate } from "drizzle-orm/neon-http/migrator";

const url = process.env.DATABASE_URL;
if (url) {
  await migrate(drizzle(url), { migrationsFolder: "./drizzle" });
  console.log("Database is up to date");
} else console.log("DATABASE_URL is not set, skipping migrations");
