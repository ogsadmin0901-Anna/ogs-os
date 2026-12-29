// Mục CHỈ XEM TRƯỚC của OGS-359 (Client Studio V3 · tab Working link) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng + câu SQL cố
// định). File prisma/sql/2026-12-29-ogs359-working-link-hide-url-created.sql tự chạy khi phát hành và ẨN cột URL + Created time của bảng
// Working link khách (cấu hình cột dùng chung mọi khách) một lần — KHÔNG sửa file đó. Câu SELECT dưới đây liệt kê ĐÚNG các cột câu UPDATE
// sẽ đổi (cùng điều kiện — test so khớp). File đã chạy rồi → chỉ còn cột người dùng tự bật lại sau phát hành (không nên chạy lại file).
// Cột "hidden" đã có sẵn (OGS-271) nên không cần câu trước db push.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS359_SQL_FILE = "prisma/sql/2026-12-29-ogs359-working-link-hide-url-created.sql";

/** Câu UPDATE của file SQL — giống hệt (test so khớp). */
export const OGS359_UPDATE = `UPDATE "customer_working_link_column" SET "hidden" = true, "updated_at" = CURRENT_TIMESTAMP WHERE "key" IN ('url', 'created_time') AND "hidden" = false;`;

export const OGS359_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs359-working-link-hide-url-created",
    ticket: "OGS-359",
    title:
      "Ẩn cột URL và Created time của bảng Working link khách (dùng chung mọi khách) để bảng mặc định đúng 6 cột như mockup Tab 3 — CEO / Quản lý bật lại qua Sửa cột (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS359_SQL_FILE,
    field: {
      table: "customer_working_link_column",
      column: "hidden",
      label: "Cột bảng Working link · Ẩn",
      pgType: "boolean",
      codeColumn: "key",
      allowed: null,
      nullable: false,
    },
    proposalSql: `
      SELECT c."id"::text AS "id",
             c."key"::text AS "code",
             c."hidden"::text AS "old",
             'true'::text AS "new",
             concat_ws(' · ', c."name", 'Vị trí ' || c."position"::text) AS "note"
        FROM "customer_working_link_column" c
       WHERE c."key" IN ('url', 'created_time') AND c."hidden" = false
       ORDER BY c."position" ASC, c."id" ASC`,
  },
];
