// Mục CHỈ XEM TRƯỚC của OGS-316 (Deadline gốc của việc — Workload theo PIC) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng +
// câu SQL cố định). File prisma/sql/2026-12-27-ogs316-original-due-date.sql tự chạy khi phát hành và ĐIỀN BÙ cột "original_due_date" của
// việc cũ: (a) Hạn đầu tiên khác rỗng trong lịch sử sửa Hạn; (b) không có lịch sử → Hạn hiện tại; không có Hạn → để trống — KHÔNG sửa file
// đó. Câu SELECT dưới đây liệt kê ĐÚNG các dòng 2 câu UPDATE sẽ đổi (cùng nguồn lịch sử — test so khớp). Giá trị cũ trống (cột mới).
// File đã chạy rồi → 0 dòng. DB chưa có cột (chưa db push) → câu "trước db push" bỏ điều kiện cột còn trống (db push tạo cột trống).
// Test: data-fix-conversions.test.ts so nguồn lịch sử + điều kiện với file SQL.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS316_SQL_FILE = "prisma/sql/2026-12-27-ogs316-original-due-date.sql";

/** Hạn đầu tiên khác rỗng trong lịch sử sửa Hạn của từng việc — GIỐNG HỆT câu con của UPDATE 2a trong file SQL (test so khớp). */
export const OGS316_HISTORY_SQL = `
    SELECT DISTINCT ON (s."wid") s."wid" AS "work_item_id", s."d" AS "first_due"
      FROM (
        SELECT q."wid", q."at", q."aid", q."pos", q."v",
               CASE WHEN q."v" ~ '^[12][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])'
                    THEN (left(q."v", 7) || '-01')::date + (substr(q."v", 9, 2)::int - 1) END AS "d"
          FROM (
            SELECT a."workItemId" AS "wid", a."createdAt" AS "at", a."id" AS "aid", 0 AS "pos", a."oldValue" AS "v"
              FROM "task_activity" a WHERE a."field" = 'deadline'
            UNION ALL
            SELECT a."workItemId", a."createdAt", a."id", 1, a."newValue"
              FROM "task_activity" a WHERE a."field" = 'deadline'
          ) q
      ) s
     WHERE s."d" IS NOT NULL AND to_char(s."d", 'YYYY-MM-DD') = left(s."v", 10)
     ORDER BY s."wid", s."at", s."aid", s."pos"`;

/** Câu UPDATE 2b (không có lịch sử → Hạn hiện tại) — giống hệt file SQL (test so khớp). */
export const OGS316_FALLBACK_UPDATE = `UPDATE "work_item" SET "original_due_date" = "deadline" WHERE "original_due_date" IS NULL AND "deadline" IS NOT NULL;`;

const proposal = (emptyColumn: string) => `
      SELECT w."id"::text AS "id",
             coalesce(w."task_code", sp."key" || '-' || w."taskNumber")::text AS "code",
             NULL::text AS "old",
             to_char(coalesce(h."first_due", w."deadline"), 'YYYY-MM-DD') AS "new",
             concat_ws(' · ',
               left(w."title", 120),
               CASE WHEN h."first_due" IS NOT NULL THEN 'Hạn đầu tiên trong lịch sử sửa Hạn' ELSE 'Không có lịch sử sửa Hạn → lấy Hạn hiện tại' END,
               'Hạn hiện tại ' || coalesce(to_char(w."deadline", 'YYYY-MM-DD'), 'trống')
             ) AS "note"
        FROM "work_item" w
        LEFT JOIN (${OGS316_HISTORY_SQL}
        ) h ON h."work_item_id" = w."id"
        LEFT JOIN "space" sp ON sp."id" = w."spaceId"
       WHERE ${emptyColumn}(h."first_due" IS NOT NULL OR w."deadline" IS NOT NULL)
       ORDER BY w."id" ASC`;

export const OGS316_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs316-original-due-date",
    ticket: "OGS-316",
    title:
      "Deadline gốc của việc cũ = Hạn đầu tiên trong lịch sử sửa Hạn; không có lịch sử thì lấy Hạn hiện tại (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS316_SQL_FILE,
    field: {
      table: "work_item",
      column: "original_due_date",
      label: "Việc · Deadline gốc",
      pgType: "date",
      codeColumn: "task_code",
      allowed: null,
      nullable: true,
    },
    proposalSql: proposal(`w."original_due_date" IS NULL AND `),
    proposalSqlBeforePush: proposal(""),
  },
];
