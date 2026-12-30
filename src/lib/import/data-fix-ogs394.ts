// Mục CHỈ XEM TRƯỚC của OGS-394 (dải trạng thái Client 360 hiện đúng hồ sơ khách) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng
// + câu SQL cố định). File prisma/sql/2026-12-30-ogs394-dealing-contract-negotiating.sql tự chạy khi phát hành — KHÔNG sửa file đó sau khi
// đã chạy. Câu SELECT dưới đây liệt kê ĐÚNG các khách câu UPDATE sẽ đổi (cùng điều kiện — test so khớp): Trạng thái hồ sơ cũ "Dealing
// contract" VÀ trạng thái mới đang Đang chào dịch vụ (PITCHING) → Đang đàm phán HĐ (NEGOTIATING). File đã chạy rồi → 0 dòng.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS394_SQL_FILE = "prisma/sql/2026-12-30-ogs394-dealing-contract-negotiating.sql";

/** Điều kiện chọn khách — giống hệt câu UPDATE của file SQL (test so khớp). */
export const OGS394_WHERE = `p."id" = c."profileStatusId"
  AND c."status" = 'PITCHING'
  AND lower(regexp_replace(regexp_replace(normalize(p."name", NFC), '\\s+', ' ', 'g'), '^ | $', '', 'g')) = 'dealing contract'`;

/** Câu UPDATE của file SQL — giống hệt (test so khớp). */
export const OGS394_UPDATE = `UPDATE "crm_customer" c
SET "status" = 'NEGOTIATING', "updatedAt" = now()
FROM "crm_profile_status" p
WHERE ${OGS394_WHERE};`;

export const OGS394_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs394-client-dealing-contract",
    ticket: "OGS-394",
    title:
      "Khách có Trạng thái hồ sơ cũ «Dealing contract» đang hiện Đang chào dịch vụ → Đang đàm phán HĐ (dải trạng thái Client 360 hiện đúng hồ sơ) — chỉ xem trước, file SQL tự chạy khi phát hành",
    previewOnly: true,
    sqlFile: OGS394_SQL_FILE,
    field: {
      table: "crm_customer",
      column: "status",
      label: "Khách hàng · Trạng thái khách",
      pgType: '"ClientStatus"',
      codeColumn: "code",
      allowed: null,
      nullable: false,
    },
    proposalSql: `
      SELECT c."id"::text AS "id",
             coalesce(c."code", '—')::text AS "code",
             'Đang chào dịch vụ'::text AS "old",
             'Đang đàm phán HĐ'::text AS "new",
             concat_ws(' · ', c."name", 'Trạng thái hồ sơ: ' || p."name", 'Không gian: ' || s."name",
                       'Tạo ' || to_char(c."createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')) AS "note"
        FROM "crm_customer" c
        JOIN "crm_profile_status" p ON ${OGS394_WHERE}
        JOIN "space" s ON s."id" = c."spaceId"
       ORDER BY c."code" ASC NULLS LAST, c."name" ASC`,
  },
];
