// Mục CHỈ XEM TRƯỚC của OGS-180 (thông báo trong app) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định).
// File prisma/sql/2026-12-19-ogs180-notifications.sql tự chạy khi phát hành và sửa dòng cũ của bảng "notification" (KHÔNG sửa file đó).
// Các câu SELECT dưới đây dựng bảng cũ → mới ĐÚNG như các câu UPDATE của file, theo thứ tự chạy của file:
//   1. category: 'system' → chat / assign / approve / due theo "type".
//   2. read_at: thông báo đã đọc, read_at trống → giờ tạo.
//   3. work_item_id: link "/spaces/<space>/work-items/<id>" trỏ tới việc còn tồn tại.
//   4. context: "Tên space · mã việc" cho thông báo có việc (kể cả việc vừa gắn ở bước 3).
// File đã chạy rồi → 0 dòng. DB chưa có cột (bản phát hành chưa db push) → `proposalSqlBeforePush`: giá trị cũ = giá trị db push điền
// (category = system, các cột khác trống).
// Test: data-fix-conversions.test.ts so OGS180_CATEGORY_TYPES với câu UPDATE của file SQL.

import type { DataFixConversion, FieldSpec } from "@/lib/import/data-fix-conversions";

export const OGS180_SQL_FILE = "prisma/sql/2026-12-19-ogs180-notifications.sql";

/** Nhóm mới → các loại chi tiết (đúng các câu UPDATE "category" của file SQL, cùng thứ tự). */
export const OGS180_CATEGORY_TYPES: Readonly<Record<string, readonly string[]>> = {
  chat: ["workitem_comment", "subtask_comment", "bug_comment", "testcase_comment", "goal_comment", "calendar_comment", "mention"],
  assign: ["task_assigned", "bug_assigned", "goal_action_assigned"],
  approve: ["task_review_request", "task_review_approved", "task_review_changes", "agent_code_review", "agent_plan_proposal", "intake_accepted", "intake_declined"],
  due: ["deadline_reminder", "task_reminder"],
};

/** Mẫu link việc + cách lấy id — giống hệt file SQL. */
const LINK_RE = `'^/spaces/[^/?#]+/work-items/[A-Za-z0-9]{1,30}([/?#]|$)'`;
const LINK_ID = `substring(n."link" from '^/spaces/[^/?#]+/work-items/([A-Za-z0-9]{1,30})')`;
const DERIVED_ID = `CASE WHEN n."link" ~ ${LINK_RE} THEN ${LINK_ID} END`;

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const ALL_TYPES = Object.values(OGS180_CATEGORY_TYPES).flat().map(lit).join(", ");
const CATEGORY_CASE = `CASE ${Object.entries(OGS180_CATEGORY_TYPES)
  .map(([cat, types]) => `WHEN n."type" IN (${types.map(lit).join(", ")}) THEN ${lit(cat)}`)
  .join(" ")} END`;

/** Giờ (timestamptz) → chữ giờ Việt Nam. */
const vnTime = (expr: string) => `to_char(${expr} AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS')`;

/** Ghi chú cho người duyệt: loại, người nhận, giờ tạo, tiêu đề. */
const NOTE = `concat_ws(' · ',
               'Loại ' || n."type",
               'Người nhận ' || u."username",
               'Tạo ' || ${vnTime(`n."createdAt"`)},
               nullif(left(btrim(n."title"), 120), ''))`;

/** Dòng ngữ cảnh — giống hệt câu UPDATE "context" của file SQL. */
const CONTEXT = `left(
  concat_ws(' · ',
    nullif(btrim(s."name"), ''),
    coalesce(nullif(w."task_code", ''), CASE WHEN w."taskNumber" IS NOT NULL THEN s."key" || '-' || w."taskNumber" END)
  ), 255)`;

const FROM = `FROM "notification" n JOIN "user" u ON u."id" = n."userId"`;
const ORDER = `ORDER BY n."createdAt" ASC, n."id" ASC`;

const field = (column: string, label: string, pgType: string, allowed: FieldSpec["allowed"], nullable: boolean): FieldSpec => ({
  table: "notification",
  column,
  label,
  pgType,
  codeColumn: null,
  allowed,
  nullable,
});

export const OGS180_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs180-notification-category",
    ticket: "OGS-180",
    title: "Thông báo cũ: nhóm 'system' → chat / assign / approve / due theo loại (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS180_SQL_FILE,
    field: field("category", "Thông báo · Nhóm", '"NotificationCategory"', Object.fromEntries(["approve", "assign", "due", "chat", "system"].map((c) => [c, []])), false),
    proposalSql: `
      SELECT n."id"::text AS "id", NULL::text AS "code", n."category"::text AS "old", ${CATEGORY_CASE} AS "new", ${NOTE} AS "note"
        ${FROM}
       WHERE n."category" = 'system' AND n."type" IN (${ALL_TYPES})
       ${ORDER}`,
    proposalSqlBeforePush: `
      SELECT n."id"::text AS "id", NULL::text AS "code", 'system'::text AS "old", ${CATEGORY_CASE} AS "new",
             concat_ws(' · ', ${NOTE}, 'DB chưa có cột — giá trị cũ là mặc định khi db push') AS "note"
        ${FROM}
       WHERE n."type" IN (${ALL_TYPES})
       ${ORDER}`,
  },
  {
    key: "ogs180-notification-read-at",
    ticket: "OGS-180",
    title: "Thông báo cũ đã đọc: giờ đọc (read_at) = giờ tạo, giờ Việt Nam (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS180_SQL_FILE,
    field: field("read_at", "Thông báo · Giờ đọc", "timestamptz", null, true),
    proposalSql: `
      SELECT n."id"::text AS "id", NULL::text AS "code", NULL::text AS "old", ${vnTime(`n."createdAt"`)} AS "new", ${NOTE} AS "note"
        ${FROM}
       WHERE n."read" = true AND n."read_at" IS NULL
       ${ORDER}`,
    proposalSqlBeforePush: `
      SELECT n."id"::text AS "id", NULL::text AS "code", NULL::text AS "old", ${vnTime(`n."createdAt"`)} AS "new",
             concat_ws(' · ', ${NOTE}, 'DB chưa có cột') AS "note"
        ${FROM}
       WHERE n."read" = true
       ${ORDER}`,
  },
  {
    key: "ogs180-notification-work-item",
    ticket: "OGS-180",
    title: "Thông báo cũ có link tới việc: gắn việc (work_item_id) để lọc quyền (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS180_SQL_FILE,
    field: field("work_item_id", "Thông báo · Việc", "text", null, true),
    proposalSql: `
      SELECT n."id"::text AS "id", NULL::text AS "code", n."work_item_id"::text AS "old", w."id"::text AS "new", ${NOTE} AS "note"
        ${FROM}
        JOIN "work_item" w ON w."id" = ${LINK_ID}
       WHERE n."work_item_id" IS NULL AND n."link" ~ ${LINK_RE}
       ${ORDER}`,
    proposalSqlBeforePush: `
      SELECT n."id"::text AS "id", NULL::text AS "code", NULL::text AS "old", w."id"::text AS "new",
             concat_ws(' · ', ${NOTE}, 'DB chưa có cột') AS "note"
        ${FROM}
        JOIN "work_item" w ON w."id" = ${LINK_ID}
       WHERE n."link" ~ ${LINK_RE}
       ${ORDER}`,
  },
  {
    key: "ogs180-notification-context",
    ticket: "OGS-180",
    title: "Thông báo cũ có việc: dòng ngữ cảnh 'Tên space · mã việc' (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS180_SQL_FILE,
    field: field("context", "Thông báo · Ngữ cảnh", "text", null, true),
    // Bước 4 của file chạy sau bước 3 → việc = work_item_id đang có, hoặc việc bước 3 sẽ gắn.
    proposalSql: `
      SELECT n."id"::text AS "id", NULL::text AS "code", n."context"::text AS "old", ${CONTEXT} AS "new", ${NOTE} AS "note"
        ${FROM}
        JOIN "work_item" w ON w."id" = coalesce(n."work_item_id", ${DERIVED_ID})
        LEFT JOIN "space" s ON s."id" = w."spaceId"
       WHERE n."context" IS NULL
       ${ORDER}`,
    proposalSqlBeforePush: `
      SELECT n."id"::text AS "id", NULL::text AS "code", NULL::text AS "old", ${CONTEXT} AS "new",
             concat_ws(' · ', ${NOTE}, 'DB chưa có cột') AS "note"
        ${FROM}
        JOIN "work_item" w ON w."id" = ${DERIVED_ID}
        LEFT JOIN "space" s ON s."id" = w."spaceId"
       ${ORDER}`,
  },
];
