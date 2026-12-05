import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function adapter() {
  const value = process.env.DATABASE_URL;
  if (!value) throw new Error("DATABASE_URL is required");
  const url = new URL(value);
  const sslMode = url.searchParams.get("ssl-mode")?.toUpperCase();
  const tlsModes = new Set(["REQUIRED", "VERIFY_CA", "VERIFY_IDENTITY"]);
  if (sslMode && sslMode !== "DISABLED" && !tlsModes.has(sslMode)) {
    throw new Error(`Unsupported DATABASE_URL ssl-mode: ${sslMode}`);
  }
  return new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    connectionLimit: 10,
    // The driver default of 1 second is too short for a hosted database.
    connectTimeout: 10_000,
    acquireTimeout: 15_000,
    // Hosted/proxied databases reject the driver's pipelined prepare+execute
    // (error 1243, "Unknown prepared statement handler (4294967295)").
    pipelining: false,
    ...(sslMode && tlsModes.has(sslMode) ? { ssl: true } : {}),
  });
}

export const prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter: adapter() });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
