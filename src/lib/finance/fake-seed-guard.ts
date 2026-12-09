import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";

// Chặn script dữ liệu giả Finance (scripts/seed-finance-fake.ts — OGS-69) chạy nhầm chỗ. THUẦN, có test.
// Bắt buộc cờ --confirm-fake-db; từ chối khi NODE_ENV=production, DATABASE_URL trống, hoặc DB là DB production (ogs_os).

export const FAKE_DB_FLAG = "--confirm-fake-db";

/** Lý do TỪ CHỐI (null = được chạy). */
export function fakeFinanceSeedRefusal(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): string | null {
  if (!argv.includes(FAKE_DB_FLAG)) return `thiếu cờ ${FAKE_DB_FLAG} (xác nhận DB đang trỏ tới là DB dữ liệu giả)`;
  if (env.NODE_ENV === "production") return "NODE_ENV=production — script dữ liệu giả không chạy ở môi trường production";
  const url = env.DATABASE_URL;
  if (!url) return "DATABASE_URL trống";
  const name = dbNameOf(url);
  if (!name) return "không đọc được tên DB trong DATABASE_URL";
  if (name === PROD_DB_NAME) return `DB "${name}" là DB production — chỉ chạy trên DB dữ liệu giả`;
  return null;
}
