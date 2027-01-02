// Mục CHỈ XEM TRƯỚC của OGS-439 (đổi mã khách nhập thử "Abc" CUS001 → TEST-ABC) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng +
// câu SQL cố định). File prisma/sql/2027-01-02-ogs439-doi-ma-khach-thu-abc.sql tự chạy khi phát hành — KHÔNG sửa file đó sau khi đã chạy.
// Anna chốt 02/01/2027 15:05: không xoá khách Abc, chỉ đổi mã (ngoại lệ 1 lần của luật "mã khách không ai sửa được") để Nhập Excel sheet 03
// không còn thấy 2 khách CUS001. Couple TX (CUS001 thật) không bị đụng: chỉ chọn theo id cố định + tên + mã cũ (test so khớp với file SQL).
// Đã có khách khác mang mã TEST-ABC → file không đổi (ghi NOTICE + audit "skipped"); mục xem trước hiện dòng đó với ghi chú "CHẶN".

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";
import { OGS409_CUSTOMER_ID, OGS409_TARGET_WHERE } from "@/lib/import/data-fix-ogs409";

export const OGS439_SQL_FILE = "prisma/sql/2027-01-02-ogs439-doi-ma-khach-thu-abc.sql";

/** Cùng khách thử với OGS-409 / 410 / 411. */
export const OGS439_CUSTOMER_ID = OGS409_CUSTOMER_ID;
export const OGS439_NEW_CODE = "TEST-ABC";

/** Chốt chặn khách — giống hệt file SQL (và OGS-409): đúng id, tên "Abc", mã CUS001. Không bao giờ chọn theo mã một mình. */
export const OGS439_TARGET_WHERE = OGS409_TARGET_WHERE;

/** Đã có khách KHÁC mang mã mới (so không phân biệt hoa thường, như Nhập Excel) → chặn. `c` = khách Abc. Giống hệt file SQL. */
export const OGS439_CODE_TAKEN = `EXISTS (SELECT 1 FROM "crm_customer" o WHERE o."id" <> c."id" AND upper(btrim(o."code")) = 'TEST-ABC')`;

export const OGS439_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs439-doi-ma-khach-thu-abc",
    ticket: "OGS-439",
    title:
      "Đổi mã khách nhập thử «Abc» (space FIN cũ) từ CUS001 → TEST-ABC để Nhập Excel hoá đơn không còn báo trùng CUS001 — không xoá khách, không đụng Couple TX (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS439_SQL_FILE,
    field: { table: "crm_customer", column: "code", label: "Khách hàng · Mã khách", pgType: "varchar", codeColumn: "code", allowed: null, nullable: true },
    proposalSql: `
      SELECT c."id"::text AS "id",
             c."code"::text AS "code",
             c."code"::text AS "old",
             'TEST-ABC'::text AS "new",
             concat_ws(' · ', c."name", 'Space ' || coalesce(s."key", c."spaceId"),
               CASE WHEN ${OGS439_CODE_TAKEN} THEN 'CHẶN: đã có khách khác mang mã TEST-ABC — file SQL không đổi' ELSE 'Sẽ đổi mã' END) AS "note"
        FROM "crm_customer" c
        LEFT JOIN "space" s ON s."id" = c."spaceId"
       WHERE ${OGS439_TARGET_WHERE}`,
  },
];
