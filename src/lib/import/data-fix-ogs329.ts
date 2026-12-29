// Mục CHỈ XEM TRƯỚC của OGS-329 (một tài khoản giữ nhiều vai V6.3) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định).
// File prisma/sql/2026-12-29-ogs329-v63-roles-list.sql tự chạy khi phát hành — KHÔNG sửa file đó sau khi đã chạy. Câu SELECT dưới đây liệt kê
// ĐÚNG các dòng câu UPDATE của file sẽ đổi (cùng điều kiện — test so khớp): tài khoản có vai (v63_role) mà danh sách vai (v63_roles) còn
// trống → danh sách = [vai đang giữ]. Người dùng cũ chưa có vai không đổi. File đã chạy rồi → 0 dòng.
// DB chưa có cột v63_roles (chưa db push của bản phát hành) → `proposalSqlBeforePush`: giá trị cũ = [] (giá trị db push điền).

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS329_SQL_FILE = "prisma/sql/2026-12-29-ogs329-v63-roles-list.sql";

/** Điều kiện của câu UPDATE trong file SQL — giống hệt (test so khớp). */
export const OGS329_UPDATE_WHERE = `"v63_role" IS NOT NULL AND cardinality(COALESCE("v63_roles", ARRAY[]::VARCHAR(10)[])) = 0`;

const select = (old: string, where: string) => `
      SELECT u."id"::text AS "id",
             u."username"::text AS "code",
             ${old} AS "old",
             ('{' || u."v63_role" || '}')::text AS "new",
             concat_ws(' · ', u."name", 'vai chính ' || u."v63_role", CASE WHEN u."locked" THEN 'Tài khoản đang khoá' END) AS "note"
        FROM "user" u
       WHERE ${where}
       ORDER BY u."username" ASC`;

export const OGS329_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs329-user-v63-roles",
    ticket: "OGS-329",
    title: "Điền danh sách vai V6.3 (v63_roles) = vai đang giữ cho tài khoản đã có vai (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS329_SQL_FILE,
    field: {
      table: "user",
      column: "v63_roles",
      label: "Người dùng · Danh sách vai V6.3",
      pgType: "varchar",
      codeColumn: "username",
      allowed: null,
      nullable: false,
    },
    proposalSql: select(`COALESCE(u."v63_roles", ARRAY[]::VARCHAR(10)[])::text`, OGS329_UPDATE_WHERE.replace(/"v63_/g, 'u."v63_')),
    proposalSqlBeforePush: select(`'{}'::text`, `u."v63_role" IS NOT NULL`),
  },
];
