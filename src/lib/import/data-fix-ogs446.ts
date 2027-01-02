// Mục CHỈ XEM TRƯỚC của OGS-446 (P&L Tài chính khớp FO) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định).
// File prisma/sql/2027-01-02-ogs446-pnl-khop-fo.sql tự chạy khi phát hành — KHÔNG sửa file đó sau khi đã chạy. Mỗi mục dựng bảng cũ → mới
// ĐÚNG điều kiện của 1 câu UPDATE trong file (test data-fix-conversions.test.ts so khớp chuỗi điều kiện). File đã chạy → 0 dòng.
//   1. Sub-category Payroll → Ghi P&L = Có (trừ 3335 / 3331 / 242 / 1281).
//   2. 2 dòng "Chứng chỉ tiền gửi Bảo Lộc" (16/12 + 29/12/2026) → Sub-category "Tiền gửi / Đầu tư".
//   3. INV-2026-041: Loại thu Đặt cọc / Thu hộ → Dịch vụ. Ghi chú kèm dấu vết để tìm nguyên nhân (nguồn tạo, người tạo, lần sửa cuối, nhật ký).
//   4. Dự án Adiva Consulting (id cố định) PRJ021 → PRJ016; đã có dự án khác mang PRJ016 → ghi chú "CHẶN" (file không đổi).

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS446_SQL_FILE = "prisma/sql/2027-01-02-ogs446-pnl-khop-fo.sql";

/** Câu 2 của file: Sub-category Payroll đang Không ghi P&L (trừ thuế nộp thay 3335 / 3331, 242, 1281). `s` = fin_expense_sub_category. */
export const OGS446_PAYROLL_WHERE = `s."category_id" = 'fincat_payroll' AND s."in_pnl" = false AND btrim(s."account_code") NOT IN ('3335', '3331', '242', '1281')`;

/** Sub-category đích "Tiền gửi / Đầu tư" (G&A, TK 1281) — ưu tiên id finsub_ga_10 do câu 1 của file thêm. `t` = fin_expense_sub_category. */
export const OGS446_DEPOSIT_TARGET = `SELECT t."id", t."category_id" FROM "fin_expense_sub_category" t WHERE t."category_id" = 'fincat_ga' AND t."name" = 'Tiền gửi / Đầu tư' AND btrim(t."account_code") = '1281' ORDER BY (t."id" = 'finsub_ga_10') DESC, t."id" LIMIT 1`;

/** Câu 3 của file: 2 dòng chứng chỉ tiền gửi (ngày 16/12 + 29/12/2026, mô tả có "tiền gửi"). `e` = fin_expense. */
export const OGS446_DEPOSIT_WHERE = `e."date" IN (DATE '2026-12-16', DATE '2026-12-29') AND lower(e."description") LIKE '%tiền gửi%'`;

/** Câu 4 của file: INV-2026-041 đang mang loại cọc / thu hộ. `i` = fin_invoice. */
export const OGS446_INVOICE_WHERE = `i."code" = 'INV-2026-041' AND i."revenue_type" IN ('DEPOSIT', 'COLLECTION_3388')`;

/** Câu 5 của file: dự án Adiva Consulting theo id cố định + mã cũ PRJ021. `p` = space_project. Không bao giờ chọn theo mã một mình. */
export const OGS446_PROJECT_ID = "xcvptvb0jwnlbrkrzz3p3y6g";
export const OGS446_PROJECT_WHERE = `p."id" = 'xcvptvb0jwnlbrkrzz3p3y6g' AND p."projectCode" = 'PRJ021'`;
export const OGS446_NEW_PROJECT_CODE = "PRJ016";
/** Đã có dự án KHÁC (mọi space) mang PRJ016 → chặn. Giống hệt file SQL. */
export const OGS446_PROJECT_CODE_TAKEN = `EXISTS (SELECT 1 FROM "space_project" o WHERE o."id" <> p."id" AND upper(btrim(o."projectCode")) = 'PRJ016')`;

const vnd = (expr: string) => `replace(to_char(${expr}, 'FM999,999,999,999,999,990'), ',', '.') || ' ₫'`;
const vnTime = (expr: string) => `to_char(${expr} AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI')`;

export const OGS446_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs446-payroll-ghi-pnl",
    ticket: "OGS-446",
    title:
      "Sub-category Payroll (lương, BHXH, freelancer) → Ghi P&L = Có, để Chi phí nhân sự lấy từ khoản chi Payroll; thuế nộp thay 3335 / 3331 giữ Không (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS446_SQL_FILE,
    field: { table: "fin_expense_sub_category", column: "in_pnl", label: "Sub-category · Ghi P&L", pgType: "boolean", codeColumn: null, allowed: null, nullable: false },
    proposalSql: `
      SELECT s."id"::text AS "id",
             (s."account_code" || ' · ' || s."name")::text AS "code",
             'Không'::text AS "old",
             'Có'::text AS "new",
             concat_ws(' · ', 'Category Payroll',
               (SELECT count(*) FROM "fin_expense" x WHERE x."sub_category_id" = s."id")::text || ' khoản chi',
               'Tháng 12/2026: ' || ${vnd(`(SELECT coalesce(sum(x."amountExVat"), 0) FROM "fin_expense" x WHERE x."sub_category_id" = s."id" AND x."date" >= DATE '2026-12-01' AND x."date" < DATE '2027-01-01')`)} || ' trước VAT sẽ vào P&L') AS "note"
        FROM "fin_expense_sub_category" s
       WHERE ${OGS446_PAYROLL_WHERE}
       ORDER BY s."sort_order", s."id"`,
  },
  {
    key: "ogs446-chung-chi-tien-gui",
    ticket: "OGS-446",
    title:
      "2 dòng «Chứng chỉ tiền gửi Bảo Lộc» (16/12 + 29/12/2026, đang G&A / Others) → Sub-category «Tiền gửi / Đầu tư» (TK 1281, không lên P&L, không vào Thực chi Ngân sách) (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS446_SQL_FILE,
    field: { table: "fin_expense", column: "sub_category_id", label: "Khoản chi · Sub-category", pgType: "varchar", codeColumn: "code", allowed: null, nullable: true },
    proposalSql: `
      SELECT e."id"::text AS "id",
             e."code"::text AS "code",
             coalesce(c."name" || ' / ' || s."name", 'Chưa phân loại')::text AS "old",
             'G&A / Tiền gửi / Đầu tư'::text AS "new",
             concat_ws(' · ', to_char(e."date", 'YYYY-MM-DD'), ${vnd(`e."amountExVat"`)} || ' trước VAT', left(btrim(e."description"), 200)) AS "note"
        FROM "fin_expense" e
        LEFT JOIN "fin_expense_category" c ON c."id" = e."category_id"
        LEFT JOIN "fin_expense_sub_category" s ON s."id" = e."sub_category_id"
       WHERE ${OGS446_DEPOSIT_WHERE}
         AND e."sub_category_id" IS DISTINCT FROM coalesce((SELECT x."id" FROM (${OGS446_DEPOSIT_TARGET}) x), 'finsub_ga_10')
       ORDER BY e."date", e."code"`,
  },
  {
    key: "ogs446-inv-041-dich-vu",
    ticket: "OGS-446",
    title:
      "INV-2026-041 (Adiva): Loại thu Đặt cọc / Thu hộ → Dịch vụ (FO sheet 03 ghi Dịch vụ) — lần thu giữ nguyên; ghi chú có nguồn tạo, người tạo, lần sửa cuối, nhật ký để tìm vì sao thành cọc (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS446_SQL_FILE,
    field: { table: "fin_invoice", column: "revenue_type", label: "Hóa đơn · Loại doanh thu", pgType: '"FinRevenueType"', codeColumn: "code", allowed: null, nullable: false },
    proposalSql: `
      SELECT i."id"::text AS "id",
             i."code"::text AS "code",
             i."revenue_type"::text AS "old",
             'REVENUE'::text AS "new",
             concat_ws(' · ',
               ${vnd(`i."amountExVat"`)} || ' trước VAT',
               'Nguồn ' || coalesce(i."data_source", '(trống — hóa đơn cũ)'),
               'Tạo ' || ${vnTime(`i."createdAt"`)} || coalesce(' bởi ' || u."name", ''),
               'Sửa lần cuối ' || ${vnTime(`i."updatedAt"`)},
               'Lần thu: ' || (SELECT count(*) FROM "fin_invoice_leg" l WHERE l."invoiceId" = i."id")::text || ' · ' ||
                 ${vnd(`(SELECT coalesce(sum(l."amount"), 0) FROM "fin_invoice_leg" l WHERE l."invoiceId" = i."id")`)},
               'Nhật ký: ' || coalesce((SELECT string_agg(a."action" || ' ' || ${vnTime(`a."created_at"`)}, ', ' ORDER BY a."created_at") FROM "audit_log" a WHERE a."entity_id" = i."id"), 'không có')
             ) AS "note"
        FROM "fin_invoice" i
        LEFT JOIN "user" u ON u."id" = i."createdById"
       WHERE ${OGS446_INVOICE_WHERE}`,
  },
  {
    key: "ogs446-doi-ma-prj021-prj016",
    ticket: "OGS-446",
    title:
      "Đổi mã dự án «Adiva – Commerce Strategy & Consulting» PRJ021 → PRJ016 (khớp SALES / FO, INV-2026-050) — chọn theo id + mã cũ; đã có dự án khác mang PRJ016 thì không đổi (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS446_SQL_FILE,
    field: { table: "space_project", column: "projectCode", label: "Dự án · Mã dự án", pgType: "varchar", codeColumn: "projectCode", allowed: null, nullable: true },
    proposalSql: `
      SELECT p."id"::text AS "id",
             p."projectCode"::text AS "code",
             p."projectCode"::text AS "old",
             'PRJ016'::text AS "new",
             concat_ws(' · ', p."name", 'Space ' || coalesce(sp."key", p."spaceId"),
               CASE WHEN ${OGS446_PROJECT_CODE_TAKEN} THEN 'CHẶN: đã có dự án khác mang mã PRJ016 — file SQL không đổi' ELSE 'Sẽ đổi mã' END) AS "note"
        FROM "space_project" p
        LEFT JOIN "space" sp ON sp."id" = p."spaceId"
       WHERE ${OGS446_PROJECT_WHERE}`,
  },
];
