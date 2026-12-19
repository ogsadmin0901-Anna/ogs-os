// Chuyển dữ liệu cũ sang mô hình V6.3 có duyệt (OGS-182): xem trước → file Excel đối chiếu → Anna duyệt → áp (bắt buộc người duyệt)
// → hoàn tác theo lô. Xem src/lib/import/README.md mục "Chuyển dữ liệu cũ sang V6.3".
//   npm run data:v63 -- preview [--only <mã lần chuyển | mã US, vd OGS-180>] [--out <thư mục>]
//   (mục OGS-180: chỉ xem trước — file SQL tự chạy khi phát hành; Anna duyệt bảng trước khi phát hành)
//   npm run data:v63 -- apply --file <file đã duyệt.xlsx> --approved-by "<người duyệt>" [--approved-at "YYYY-MM-DD HH:mm"]
//   npm run data:v63 -- rollback --batch <mã lô> --approved-by "<người duyệt hoàn tác>"
import { config } from "dotenv";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { dataFixCli } from "../src/lib/import/data-fix-cli";

// Như prisma/seed.ts: nạp .env.local (dev) rồi .env. KHÔNG nạp .env.production — trên máy chủ, DATABASE_URL lấy từ môi trường.
config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

dataFixCli(process.argv.slice(2), {
  env: process.env,
  openStore: async () => {
    const { PrismaClient } = await import("@prisma/client");
    const { PrismaDataFixStore } = await import("../src/lib/import/data-fix-db");
    const db = new PrismaClient();
    return { store: new PrismaDataFixStore(db), close: () => db.$disconnect() };
  },
  readFile: (file) => readFile(file),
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
