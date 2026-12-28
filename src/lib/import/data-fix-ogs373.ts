// Mục CHỈ XEM TRƯỚC của OGS-373 (mở lại nút VI | EN) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định).
// File prisma/sql/2026-12-28-ogs373-user-locale-reset-vi.sql tự chạy khi phát hành và đưa mọi tài khoản đang lưu ngôn ngữ "en" về "vi"
// một lần — KHÔNG sửa file đó. Câu SELECT dưới đây liệt kê ĐÚNG các dòng câu UPDATE sẽ đổi (cùng điều kiện — test so khớp).
// File đã chạy rồi → chỉ còn người tự bấm EN sau phát hành (không nên chạy lại file). Cột đã có sẵn (OGS-73) nên không cần câu trước db push.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS373_SQL_FILE = "prisma/sql/2026-12-28-ogs373-user-locale-reset-vi.sql";

/** Câu UPDATE của file SQL — giống hệt (test so khớp). */
export const OGS373_UPDATE = `UPDATE "user" SET "locale" = 'vi' WHERE "locale" = 'en';`;

export const OGS373_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs373-user-locale-vi",
    ticket: "OGS-373",
    title:
      "Đưa ngôn ngữ giao diện của mọi tài khoản đang lưu Tiếng Anh (en) về Tiếng Việt (vi) — ai muốn tiếng Anh bấm EN lại 1 lần (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS373_SQL_FILE,
    field: {
      table: "user",
      column: "locale",
      label: "Người dùng · Ngôn ngữ giao diện",
      pgType: "varchar",
      codeColumn: "username",
      allowed: null,
      nullable: false,
    },
    proposalSql: `
      SELECT u."id"::text AS "id",
             u."username"::text AS "code",
             u."locale"::text AS "old",
             'vi'::text AS "new",
             concat_ws(' · ', u."name", CASE WHEN u."locked" THEN 'Tài khoản đang khoá' END) AS "note"
        FROM "user" u
       WHERE u."locale" = 'en'
       ORDER BY u."username" ASC`,
  },
];
