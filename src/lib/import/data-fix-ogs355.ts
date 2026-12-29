// Mục CHỈ XEM TRƯỚC của OGS-355 (space General thành mẫu "Đơn giản") cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định).
// File prisma/sql/2026-12-29-ogs355-2-space-general.sql tự chạy khi phát hành — KHÔNG sửa file đó. Các câu SELECT dưới đây liệt kê ĐÚNG
// các dòng file sẽ đổi / thêm (cùng điều kiện — test so khớp):
//   1. space GEN: loại CRM → SIMPLE (Ghi chú báo số dòng dữ liệu CRM; > 0 → file sẽ DỪNG, không đổi gì — cần cách dự phòng có người duyệt);
//   2. việc của space GEN: Không gian cũ → GENERAL (workspace → general), kể cả việc đã xoá mềm;
//   3. người dùng V6.3 chưa là thành viên GEN → thêm làm Thành viên.
// File đã chạy rồi → 0 dòng. Không dùng giá trị enum mới (so dạng chữ) → chạy được cả trước db push của bản phát hành.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS355_SQL_FILE = "prisma/sql/2026-12-29-ogs355-2-space-general.sql";

/** Điều kiện tìm space General — giống hệt file SQL (test so khớp). */
export const OGS355_GEN_WHERE = `upper(trim(s."key")) = 'GEN'`;

/** Đếm dữ liệu chỉ CRM dùng của space GEN — cùng các bảng file SQL kiểm (test so khớp tên bảng). */
export const OGS355_CRM_TABLES = ["crm_customer", "crm_partner", "crm_campaign", "crm_customer_activity"] as const;

const crmRows = `(${OGS355_CRM_TABLES.map((t) => `(SELECT count(*) FROM "${t}" x WHERE x."spaceId" = s."id")`).join(" + ")}
              + (SELECT count(*) FROM "work_item" d JOIN "work_item_type" dt ON dt."id" = d."typeId" WHERE d."spaceId" = s."id" AND dt."name" = 'Deal'))`;

export const OGS355_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs355-space-gen-type",
    ticket: "OGS-355",
    title:
      "Space General (mã GEN) đổi loại CRM → Đơn giản (SIMPLE), giữ nguyên việc — có dữ liệu CRM thì file dừng, không đổi gì (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS355_SQL_FILE,
    field: {
      table: "space",
      column: "type",
      label: "Space · Loại",
      pgType: '"SpaceType"',
      codeColumn: "key",
      allowed: null,
      nullable: false,
    },
    proposalSql: `
      SELECT s."id"::text AS "id",
             s."key"::text AS "code",
             s."type"::text AS "old",
             'SIMPLE'::text AS "new",
             concat_ws(' · ', s."name",
               (SELECT count(*) FROM "work_item" w WHERE w."spaceId" = s."id")::text || ' việc',
               CASE WHEN ${crmRows} > 0
                 THEN 'CÓ ' || ${crmRows}::text || ' dòng dữ liệu CRM — file SẼ DỪNG, không đổi gì'
                 ELSE 'Không có dữ liệu CRM — đổi loại tại chỗ' END) AS "note"
        FROM "space" s
       WHERE ${OGS355_GEN_WHERE} AND s."type"::text = 'CRM'
       ORDER BY s."key" ASC`,
  },
  {
    key: "ogs355-work-item-area-general",
    ticket: "OGS-355",
    title: "Việc của space General (GEN) chuyển Không gian sang General (GENERAL), kể cả việc đã xoá (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS355_SQL_FILE,
    field: {
      table: "work_item",
      column: "area",
      label: "Việc · Không gian",
      pgType: '"WorkArea"',
      codeColumn: "task_code",
      allowed: null,
      nullable: false,
    },
    proposalSql: `
      SELECT w."id"::text AS "id",
             coalesce(w."task_code", s."key" || '-' || w."taskNumber"::text)::text AS "code",
             w."area"::text AS "old",
             'GENERAL'::text AS "new",
             concat_ws(' · ', left(w."title", 200),
               'workspace ' || coalesce(w."workspace"::text, '(trống)') || ' → general',
               CASE WHEN w."deleted_at" IS NOT NULL THEN 'Đã xoá mềm' END) AS "note"
        FROM "work_item" w
        JOIN "space" s ON s."id" = w."spaceId"
       WHERE ${OGS355_GEN_WHERE}
         AND (w."area"::text IS DISTINCT FROM 'GENERAL' OR w."workspace"::text IS DISTINCT FROM 'general')
       ORDER BY w."createdAt" ASC, w."id" ASC`,
  },
  {
    key: "ogs355-space-gen-members",
    ticket: "OGS-355",
    title: "Thêm mọi người dùng có vai V6.3 chưa ở space General (GEN) làm Thành viên (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS355_SQL_FILE,
    field: {
      table: "space_member",
      column: "userId",
      label: "Space General · Thành viên",
      pgType: "varchar",
      codeColumn: null,
      allowed: null,
      nullable: false,
    },
    proposalSql: `
      SELECT u."id"::text AS "id",
             u."username"::text AS "code",
             ''::text AS "old",
             'Thành viên GEN'::text AS "new",
             concat_ws(' · ', u."name", 'vai ' || u."v63_role", CASE WHEN u."locked" THEN 'Tài khoản đang khoá' END) AS "note"
        FROM "user" u
        JOIN "space" s ON ${OGS355_GEN_WHERE}
       WHERE u."v63_role" IS NOT NULL AND u."role"::text <> 'SYSTEM'
         AND NOT EXISTS (SELECT 1 FROM "space_member" m WHERE m."spaceId" = s."id" AND m."userId" = u."id")
       ORDER BY u."username" ASC`,
  },
];
