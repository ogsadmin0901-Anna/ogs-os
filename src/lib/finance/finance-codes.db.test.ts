import { test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import { bumpFinanceCounter } from "./finance-codes";

// AC2 (OGS-69): nhiều giao dịch cấp mã CÙNG LÚC trên Postgres thật → không trùng số, không lỗi.
// Chỉ chạy khi có DB thử: FINANCE_TEST_DATABASE_URL=postgresql://…/agt_x node --import tsx --test src/lib/finance/finance-codes.db.test.ts
// (DB đã có bảng fin_code_counter — prisma db push). Từ chối DB thật (tên bắt đầu bằng "ogs_os"). Dùng key riêng "TST", xoá sau khi chạy.

const URL = process.env.FINANCE_TEST_DATABASE_URL;
const name = dbNameOf(URL) ?? "";
const skip = !URL ? "không có FINANCE_TEST_DATABASE_URL" : name.toLowerCase().startsWith(PROD_DB_NAME) ? `DB "${name}" là DB thật` : false;

test("AC2: 25 giao dịch song song cấp mã → 25 số khác nhau, liền nhau", { skip }, async () => {
  const db = new PrismaClient({ datasourceUrl: URL });
  const KEY = "TST";
  try {
    await db.finCodeCounter.deleteMany({ where: { key: KEY } });
    const values = await Promise.all(
      Array.from({ length: 25 }, () =>
        db.$transaction(async (tx) => {
          const v = await bumpFinanceCounter(tx, KEY);
          // giữ giao dịch mở 1 lúc để các giao dịch khác phải đợi khoá dòng bộ đếm
          await new Promise((r) => setTimeout(r, 5));
          return v;
        }),
      ),
    );
    assert.equal(new Set(values).size, 25);
    assert.deepEqual([...values].sort((a, b) => a - b), Array.from({ length: 25 }, (_, i) => i + 1));
  } finally {
    await db.finCodeCounter.deleteMany({ where: { key: KEY } });
    await db.$disconnect();
  }
});
