// Mục CHỈ XEM TRƯỚC của OGS-431 (Working link Client hiện URL + Created date · Working File FIN thêm Brand) cho lệnh `npm run data:v63`
// (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định). File prisma/sql/2026-12-31-ogs431-2-working-link-brand-date.sql tự chạy khi phát hành —
// KHÔNG sửa file đó. Mỗi câu SELECT dưới đây liệt kê ĐÚNG các dòng 1 câu của file sẽ đổi / thêm (cùng điều kiện — test so khớp). File đã chạy
// rồi → 0 dòng. Các cột đọc đều đã có từ trước (OGS-271, OGS-302, OGS-396) nên không cần câu trước db push.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS431_SQL_FILE = "prisma/sql/2026-12-31-ogs431-2-working-link-brand-date.sql";

/** 4 câu ghi của file SQL — giống hệt (test so khớp). */
export const OGS431_URL_UPDATE = `UPDATE "customer_working_link_column" SET "hidden" = false, "updated_at" = CURRENT_TIMESTAMP WHERE "key" = 'url' AND "hidden" = true;`;
export const OGS431_CREATED_UPDATE = `UPDATE "customer_working_link_column" SET "hidden" = false, "name" = CASE WHEN "name" = 'Created time' THEN 'Created date' ELSE "name" END, "updated_at" = CURRENT_TIMESTAMP WHERE "key" = 'created_time' AND ("hidden" = true OR "name" = 'Created time');`;
export const OGS431_BRAND_INSERT = `INSERT INTO "office_working_file_column" ("id", "area", "key", "name", "type", "position", "hidden", "options", "created_at", "updated_at") VALUES ('wfc_fin_brand', 'FINANCE', 'brand', 'Brand', 'BRAND', 1, false, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING;`;
export const OGS431_PREF_UPDATE = `UPDATE "office_working_file_column_pref" SET "visible" = "visible" || '["wfc_fin_brand"]'::jsonb WHERE "area" = 'FINANCE' AND jsonb_typeof("visible") = 'array' AND NOT ("visible" ? 'wfc_fin_brand');`;

/** Điều kiện của câu UPDATE lựa chọn cột (dùng chung cho câu xem trước, bí danh p). */
export const OGS431_PREF_WHERE = `p."area" = 'FINANCE' AND jsonb_typeof(p."visible") = 'array' AND NOT (p."visible" ? 'wfc_fin_brand')`;

const CLIENT_FIELD = { table: "customer_working_link_column", codeColumn: "key", allowed: null, nullable: false } as const;

export const OGS431_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs431-client-columns-show",
    ticket: "OGS-431",
    title:
      "Bật hiện cột URL và Created của bảng Working link khách (cấu hình dùng chung mọi khách) để bảng đủ 8 cột — không đụng link nào (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS431_SQL_FILE,
    field: { ...CLIENT_FIELD, column: "hidden", label: "Cột bảng Working link · Ẩn", pgType: "boolean" },
    proposalSql: `
      SELECT c."id"::text AS "id",
             c."key"::text AS "code",
             c."hidden"::text AS "old",
             'false'::text AS "new",
             concat_ws(' · ', c."name", 'Vị trí ' || c."position"::text) AS "note"
        FROM "customer_working_link_column" c
       WHERE c."key" IN ('url', 'created_time') AND c."hidden" = true
       ORDER BY c."position" ASC, c."id" ASC`,
  },
  {
    key: "ogs431-client-created-rename",
    ticket: "OGS-431",
    title:
      "Đổi tên cột \"Created time\" → \"Created date\" của bảng Working link khách (chỉ khi tên đang đúng \"Created time\"; ô chỉ hiện ngày) (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS431_SQL_FILE,
    field: { ...CLIENT_FIELD, column: "name", label: "Cột bảng Working link · Tên", pgType: "varchar" },
    proposalSql: `
      SELECT c."id"::text AS "id",
             c."key"::text AS "code",
             c."name"::text AS "old",
             'Created date'::text AS "new",
             concat_ws(' · ', CASE WHEN c."hidden" THEN 'Đang ẩn → bật hiện' ELSE 'Đang hiện' END, 'Vị trí ' || c."position"::text) AS "note"
        FROM "customer_working_link_column" c
       WHERE c."key" = 'created_time' AND c."name" = 'Created time'
       ORDER BY c."id" ASC`,
  },
  {
    key: "ogs431-fin-brand-column",
    ticket: "OGS-431",
    title:
      "Thêm cột Brand (kiểu Brand, không bắt buộc) cho Working File Tài chính — dòng MỚI, link cũ để trống Brand (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS431_SQL_FILE,
    field: {
      table: "office_working_file_column",
      column: "name",
      label: "Cột Working File Tài chính · Thêm cột",
      pgType: "varchar",
      codeColumn: "key",
      allowed: null,
      nullable: false,
    },
    proposalSql: `
      SELECT 'wfc_fin_brand'::text AS "id",
             'brand'::text AS "code",
             '(chưa có cột)'::text AS "old",
             'Brand'::text AS "new",
             'Thêm 1 cột mới · kiểu Brand · không bắt buộc · link cũ để trống'::text AS "note"
       WHERE NOT EXISTS (SELECT 1 FROM "office_working_file_column" x WHERE x."id" = 'wfc_fin_brand' OR (x."area" = 'FINANCE' AND x."key" = 'brand'))`,
  },
  {
    key: "ogs431-fin-brand-pref",
    ticket: "OGS-431",
    title:
      "Thêm Brand vào lựa chọn cột đã lưu của từng người ở Working File Tài chính — các cột đã bật / tắt giữ nguyên, người đã có Brand bỏ qua (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS431_SQL_FILE,
    field: {
      table: "office_working_file_column_pref",
      column: "visible",
      label: "Working File Tài chính · Cột đang bật (theo người)",
      pgType: "jsonb",
      codeColumn: null,
      allowed: null,
      nullable: false,
    },
    proposalSql: `
      SELECT p."user_id"::text AS "id",
             u."username"::text AS "code",
             p."visible"::text AS "old",
             (p."visible" || '["wfc_fin_brand"]'::jsonb)::text AS "new",
             u."name"::text AS "note"
        FROM "office_working_file_column_pref" p
        JOIN "user" u ON u."id" = p."user_id"
       WHERE ${OGS431_PREF_WHERE}
       ORDER BY u."username" ASC`,
  },
];
