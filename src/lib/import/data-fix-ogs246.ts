// Mục CHỈ XEM TRƯỚC của OGS-246 (Quy tắc tính công — sửa lịch lễ 2027 đã nạp ở OGS-215) cho lệnh `npm run data:v63` (OGS-182) — THUẦN
// (chỉ hằng + câu SQL cố định). File prisma/sql/2026-12-24-ogs246-attendance-rules.sql tự chạy khi phát hành và SỬA 2 dòng holiday: Giỗ Tổ
// Hùng Vương (16/04/2027) và Nghỉ bù Quốc tế Lao động (03/05/2027) thành Chưa xác nhận, để trống ngày (Anna: không tự đoán ngày) — KHÔNG
// sửa file đó. Câu SELECT dưới đây liệt kê ĐÚNG các dòng câu UPDATE sẽ đổi (cùng điều kiện). Giá trị mới trống = để trống ngày.
// File đã chạy rồi → 0 dòng. DB chưa có cột status (chưa db push) → câu "trước db push" bỏ điều kiện status (db push điền 'confirmed').
// Hoàn tác: prisma/sql/manual/2026-12-24-ogs246-attendance-rules-rollback.sql. Test: data-fix-conversions.test.ts so điều kiện với file SQL.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS246_SQL_FILE = "prisma/sql/2026-12-24-ogs246-attendance-rules.sql";

/** Điều kiện — giống hệt WHERE của câu UPDATE "holiday" trong file SQL (test so khớp). */
export const OGS246_WHERE = `"id" IN ('hol-2027-04-16', 'hol-2027-05-03') AND "date" IS NOT NULL AND "status" = 'confirmed'`;

/** Trước db push chưa có cột status (db push điền 'confirmed' cho mọi dòng cũ). */
const WHERE_BEFORE_PUSH = `"id" IN ('hol-2027-04-16', 'hol-2027-05-03') AND "date" IS NOT NULL`;

const proposal = (where: string) => `
      SELECT "id"::text AS "id",
             NULL::text AS "code",
             to_char("date", 'YYYY-MM-DD') AS "old",
             NULL::text AS "new",
             "name" || ' → Chưa xác nhận, để trống ngày (Nhân sự nhập khi có thông báo chính thức)' AS "note"
        FROM "holiday"
       WHERE ${where}
       ORDER BY "date" ASC, "id" ASC`;

export const OGS246_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs246-holiday-unconfirmed",
    ticket: "OGS-246",
    title: "Lịch lễ 2027: Giỗ Tổ Hùng Vương và Nghỉ bù 1/5 thành Chưa xác nhận, để trống ngày (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS246_SQL_FILE,
    field: {
      table: "holiday",
      column: "date",
      label: "Ngày nghỉ lễ · Ngày",
      pgType: "date",
      codeColumn: null,
      allowed: null,
      nullable: true,
    },
    proposalSql: proposal(OGS246_WHERE),
    proposalSqlBeforePush: proposal(WHERE_BEFORE_PUSH),
  },
];
