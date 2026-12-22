// Mục CHỈ XEM TRƯỚC của OGS-201 (thu quyền Finance của vai trò HR cũ) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng + câu SQL
// cố định). File prisma/sql/2026-12-21-ogs201-hr-finance-view.sql tự chạy khi phát hành và XOÁ dòng role_permission (vai trò hệ thống
// 'hr' × finance.view / finance.manage) — KHÔNG sửa file đó. Câu SELECT dưới đây liệt kê ĐÚNG các dòng câu DELETE sẽ xoá (cùng điều
// kiện), kèm số người đang giữ vai trò HR để Anna biết ai mất quyền vào /finance. Giá trị mới trống = dòng quyền bị xoá.
// File đã chạy rồi → 0 dòng. Bảng / cột có từ trước nên câu "trước db push" giống hệt câu chính.
// Test: data-fix-conversions.test.ts so điều kiện với câu DELETE của file SQL.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS201_SQL_FILE = "prisma/sql/2026-12-21-ogs201-hr-finance-view.sql";

/** Vai trò bị thu + các quyền bị thu (đúng câu DELETE của file SQL). */
export const OGS201_ROLE_KEY = "hr";
export const OGS201_PERMISSION_KEYS = ["finance.view", "finance.manage"] as const;

/** Điều kiện chung — giống hệt WHERE của câu DELETE (test so khớp). */
export const OGS201_WHERE = `rp."roleId" = r."id"
  AND rp."permissionId" = p."id"
  AND r."key" = 'hr' AND r."isSystem" = true AND r."isAdmin" = false
  AND p."key" IN ('finance.view', 'finance.manage')`;

const PROPOSAL_SQL = `
      SELECT rp."id"::text AS "id",
             r."key"::text AS "code",
             p."key"::text AS "old",
             NULL::text AS "new",
             concat_ws(' · ',
               'Vai trò ' || r."name",
               'Thu quyền ' || p."label",
               (SELECT count(*) FROM "user_role_assignment" a WHERE a."roleId" = r."id")::text || ' người đang giữ vai trò',
               (SELECT left(string_agg(u."username", ', ' ORDER BY u."username"), 300)
                  FROM "user_role_assignment" a JOIN "user" u ON u."id" = a."userId" WHERE a."roleId" = r."id")
             ) AS "note"
        FROM "role_permission" rp, "role" r, "permission" p
       WHERE ${OGS201_WHERE}
       ORDER BY p."key" ASC, rp."id" ASC`;

export const OGS201_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs201-hr-finance-revoke",
    ticket: "OGS-201",
    title: "Thu quyền Finance của vai trò HR cũ: xoá dòng quyền finance.view / finance.manage (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS201_SQL_FILE,
    field: {
      table: "role_permission",
      column: "permissionId",
      label: "Quyền của vai trò",
      pgType: "text",
      codeColumn: null,
      allowed: null,
      nullable: true,
    },
    proposalSql: PROPOSAL_SQL,
    proposalSqlBeforePush: PROPOSAL_SQL,
  },
];
