import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { describeDb } from "../prisma/db-guard";
import { normalizedNameFix } from "../src/lib/crm/customer-name";

/**
 * OGS-84 — điền lại "tên chuẩn hoá" (crm_customer.normalizedName) cho khách cũ bằng normalizeCustomerName (giống lúc tạo / đổi tên
 * trên web). Cần khi DB dùng locale C: file SQL OGS-57 (prisma/sql/2026-12-08-ogs57-crm-customer-cus.sql, mục 4) dùng lower() của
 * Postgres, locale C không hạ chữ hoa tiếng Việt ("CÔNG TY ABC" → "cÔng ty abc") → tạo "CÔNG TY ABC" khi đã có "Công ty ABC" không bị
 * chặn trùng. Kiểm trước:  psql "$DATABASE_URL" -c 'SHOW lc_ctype;'   (kết quả "C" / "POSIX" → cần chạy script).
 *
 *   npx tsx scripts/backfill-customer-normalized-name.ts           # chạy thử: chỉ đếm + in vài ví dụ, KHÔNG ghi
 *   npx tsx scripts/backfill-customer-normalized-name.ts --apply   # ghi thật
 *
 * Chạy lại nhiều lần an toàn: chỉ ghi khách có tên chuẩn hoá khác kết quả normalizeCustomerName; tên rỗng → bỏ qua. Không đổi tên
 * hiển thị, không gộp khách đã trùng. DB: DATABASE_URL từ .env.local / .env.production / .env (như scripts/agent-token.ts).
 */

config({ path: ".env.local", quiet: true });
config({ path: ".env.production", quiet: true });
config({ path: ".env", quiet: true });

const BATCH = 500;
const SAMPLE = 10;

const db = new PrismaClient();

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  console.log(`DB: ${describeDb(process.env.DATABASE_URL)} · chế độ: ${apply ? "GHI THẬT (--apply)" : "chạy thử (thêm --apply để ghi)"}`);
  const [{ lc_ctype: ctype } = { lc_ctype: "?" }] = await db.$queryRaw<{ lc_ctype: string }[]>`SHOW lc_ctype`;
  console.log(`lc_ctype = ${ctype}`);

  let cursor: string | undefined;
  let scanned = 0;
  let needFix = 0;
  let written = 0;
  for (;;) {
    const rows = await db.crmCustomer.findMany({
      select: { id: true, name: true, normalizedName: true },
      orderBy: { id: "asc" },
      take: BATCH,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1].id;
    scanned += rows.length;
    for (const row of rows) {
      const next = normalizedNameFix(row);
      if (next === null) continue;
      needFix++;
      if (needFix <= SAMPLE) console.log(`  ${row.id}: "${row.normalizedName}" → "${next}"`);
      if (!apply) continue;
      // Chỉ ghi khi giá trị trong DB vẫn là giá trị đã đọc (người khác vừa đổi tên thì giữ giá trị mới của họ).
      const { count } = await db.crmCustomer.updateMany({ where: { id: row.id, normalizedName: row.normalizedName }, data: { normalizedName: next } });
      written += count;
    }
  }
  console.log(`Đã xem ${scanned} khách · cần sửa ${needFix}${apply ? ` · đã ghi ${written}` : ""}.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
