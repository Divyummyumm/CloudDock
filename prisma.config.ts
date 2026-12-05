import "dotenv/config";
import { defineConfig, env } from "prisma/config";

// `prisma generate` only reads the schema and never connects, so it must not
// fail just because .env is missing. Commands that do connect (migrate, studio)
// still require a real DATABASE_URL and say so clearly.
const generating = process.argv.includes("generate");
const url = generating && !process.env.DATABASE_URL
  ? "mysql://placeholder:placeholder@127.0.0.1:3306/placeholder"
  : env("DATABASE_URL");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url },
});
