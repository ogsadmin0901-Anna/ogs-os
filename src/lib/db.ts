import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasources: {
      db: {
        url: process.env.DATABASE_URL,
      },
    },
    // Connection pool: Prisma manages pool internally
    // For 50-100 users, limit pool size to prevent exhausting PostgreSQL connections
    // Default: num_physical_cpus * 2 + 1. Override via DATABASE_URL params:
    // ?connection_limit=20&pool_timeout=10
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
