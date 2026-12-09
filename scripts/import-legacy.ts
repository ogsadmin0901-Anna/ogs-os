// Import một lần dữ liệu cũ từ Google Sheet tải về (OGS-70 DATA-02). CHỈ chạy trên DB dữ liệu giả — xem src/lib/import/README.md.
//   npm run import:legacy -- --dir <thư mục> --sources sales,hr --confirm-fake-db [--crm-space <key>] [--out <thư mục>] [--by <tên>]
import { config } from "dotenv";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describeDb } from "../prisma/db-guard";
import { legacyImportCli } from "../src/lib/import/cli";

// Như prisma/seed.ts: nạp .env.local (dev) rồi .env. KHÔNG nạp .env.production.
config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

legacyImportCli(process.argv.slice(2), {
  env: process.env,
  dbLabel: describeDb(process.env.DATABASE_URL),
  openStore: async () => {
    const { PrismaClient } = await import("@prisma/client");
    const { PrismaImportStore } = await import("../src/lib/import/prisma-store");
    const db = new PrismaClient();
    return { store: new PrismaImportStore(db), close: () => db.$disconnect() };
  },
  writeFile: async (file, data) => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data);
  },
  log: (line) => console.log(line),
})
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error("❌", err instanceof Error ? err.message : err);
    process.exit(1);
  });
