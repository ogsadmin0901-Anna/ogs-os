// Hoàn tác 1 lô import (OGS-70 DATA-02): cả lô hoặc không xoá gì. CHỈ chạy trên DB dữ liệu giả — xem src/lib/import/README.md.
//   npm run import:rollback -- --batch <mã lô> --confirm-fake-db
import { config } from "dotenv";
import { describeDb } from "../prisma/db-guard";
import { rollbackCli } from "../src/lib/import/cli";

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

rollbackCli(process.argv.slice(2), {
  env: process.env,
  dbLabel: describeDb(process.env.DATABASE_URL),
  openStore: async () => {
    const { PrismaClient } = await import("@prisma/client");
    const { PrismaImportStore } = await import("../src/lib/import/prisma-store");
    const db = new PrismaClient();
    return { store: new PrismaImportStore(db), close: () => db.$disconnect() };
  },
  writeFile: async () => {},
  log: (line) => console.log(line),
})
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error("❌", err instanceof Error ? err.message : err);
    process.exit(1);
  });
