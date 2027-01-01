import { defineConfig } from "drizzle-kit";
import { databaseUrl } from "./connection";
export default defineConfig({
  dialect: "postgresql",
  schema: "./schema.ts",
  out: "./migrations",
  dbCredentials: { url: databaseUrl },
});
