// Mục CHỈ XEM TRƯỚC của OGS-368 (PRJ theo báo giá + email, phụ lục 6 trạng thái) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng
// + câu SQL cố định). File prisma/sql/2026-12-29-ogs368-prj-quote-annex.sql tự chạy khi phát hành — KHÔNG sửa file đó. Hai câu SELECT dưới
// đây liệt kê ĐÚNG các dòng file sẽ đổi (cùng điều kiện — test so khớp):
//   1. Trạng thái phụ lục cũ → mới: Nháp / Chờ CEO duyệt / CEO đã duyệt → Đang soạn; Đã cấp PRJ → Đã ký (Đã ký giữ nguyên).
//   2. Ngày ký (cột mới signed_date, db push tạo — trước db push giá trị cũ = trống) lấy theo giờ VN của lúc tải file ký cũ (signed_at).
// File đã chạy rồi → 0 dòng.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS368_SQL_FILE = "prisma/sql/2026-12-29-ogs368-prj-quote-annex.sql";

/** Các câu UPDATE dữ liệu của file SQL — giống hệt (test so khớp). */
export const OGS368_STATUS_UPDATES = [
  `UPDATE "annexes" SET "status" = 'DRAFTING', "updated_at" = now() WHERE "status"::text IN ('DRAFT', 'SUBMITTED', 'CEO_APPROVED');`,
  `UPDATE "annexes" SET "status" = 'SIGNED', "updated_at" = now() WHERE "status"::text = 'PROJECT_ISSUED';`,
] as const;
export const OGS368_SIGNED_DATE_UPDATE = `UPDATE "annexes"
SET "signed_date" = ("signed_at" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
WHERE "signed_date" IS NULL AND "signed_at" IS NOT NULL;`;

const STATUS_NAME = `CASE a."status"::text
               WHEN 'DRAFT' THEN 'Nháp' WHEN 'SUBMITTED' THEN 'Chờ CEO duyệt' WHEN 'CEO_APPROVED' THEN 'CEO đã duyệt'
               WHEN 'PROJECT_ISSUED' THEN 'Đã cấp PRJ' ELSE a."status"::text END`;

/** Ghi chú chung: khách · nhãn · PRJ (nếu có) · CEO đã duyệt lúc (giữ nguyên ở trường riêng). */
const NOTE = `concat_ws(' · ',
               concat_ws(' → ', c."name", b."name"),
               CASE WHEN p."id" IS NOT NULL THEN coalesce(p."projectCode", p."name") END,
               CASE WHEN a."ceo_approved_at" IS NOT NULL
                    THEN 'CEO duyệt ' || to_char(a."ceo_approved_at" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI') || ' (giữ nguyên)' END)`;

const FROM = `FROM "annexes" a
        JOIN "crm_customer" c ON c."id" = a."client_id"
        JOIN "customer_brand" b ON b."id" = a."brand_id"
        LEFT JOIN "space_project" p ON p."id" = a."project_id"`;

const signedDateSql = (oldExpr: string, where: string) => `
      SELECT a."id"::text AS "id",
             coalesce(a."number", '—')::text AS "code",
             ${oldExpr} AS "old",
             to_char((a."signed_at" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS "new",
             ${NOTE} AS "note"
        ${FROM}
       WHERE ${where}
       ORDER BY a."created_at" ASC, a."id" ASC`;

export const OGS368_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs368-annex-status",
    ticket: "OGS-368",
    title:
      "Đổi trạng thái phụ lục cũ sang 6 trạng thái mới: Nháp / Chờ CEO duyệt / CEO đã duyệt → Đang soạn; Đã cấp PRJ → Đã ký (CEO duyệt giữ ở trường riêng; PRJ đã cấp không đổi) — chỉ xem trước, file SQL tự chạy khi phát hành",
    previewOnly: true,
    sqlFile: OGS368_SQL_FILE,
    field: {
      table: "annexes",
      column: "status",
      label: "Phụ lục · Trạng thái",
      pgType: '"AnnexStatus"',
      codeColumn: "number",
      allowed: null,
      nullable: false,
    },
    proposalSql: `
      SELECT a."id"::text AS "id",
             coalesce(a."number", '—')::text AS "code",
             (${STATUS_NAME})::text AS "old",
             CASE WHEN a."status"::text = 'PROJECT_ISSUED' THEN 'Đã ký' ELSE 'Đang soạn' END AS "new",
             ${NOTE} AS "note"
        ${FROM}
       WHERE a."status"::text IN ('DRAFT', 'SUBMITTED', 'CEO_APPROVED', 'PROJECT_ISSUED')
       ORDER BY a."status"::text ASC, a."created_at" ASC, a."id" ASC`,
  },
  {
    key: "ogs368-annex-signed-date",
    ticket: "OGS-368",
    title: "Điền Ngày ký của phụ lục cũ theo lúc tải file hai bên ký (giờ VN) — chỉ xem trước, file SQL tự chạy khi phát hành",
    previewOnly: true,
    sqlFile: OGS368_SQL_FILE,
    field: {
      table: "annexes",
      column: "signed_date",
      label: "Phụ lục · Ngày ký",
      pgType: "date",
      codeColumn: "number",
      allowed: null,
      nullable: true,
    },
    proposalSql: signedDateSql(`to_char(a."signed_date", 'YYYY-MM-DD')`, `a."signed_date" IS NULL AND a."signed_at" IS NOT NULL`),
    // Trước db push: cột signed_date chưa có (db push tạo, để trống) → giá trị cũ = trống.
    proposalSqlBeforePush: signedDateSql(`NULL::text`, `a."signed_at" IS NOT NULL`),
  },
];
