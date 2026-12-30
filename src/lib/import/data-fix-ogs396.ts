// Mục CHỈ XEM TRƯỚC của OGS-396 (FIN Studio V4 · tab Working File của Tài chính) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng +
// câu SQL cố định). File prisma/sql/2026-12-30-ogs396-fin-working-file-type.sql tự chạy khi phát hành: thêm cột Type của khu Tài chính và
// gán Type cho link Tài chính cũ theo Nhóm (Thuế → Tax, Hợp đồng → Contract, Hóa đơn → Invoice, Ngân hàng → Bank, còn lại → Other) — KHÔNG sửa
// file đó. Câu SELECT dưới đây liệt kê ĐÚNG các link câu UPDATE sẽ đổi (cùng điều kiện, cùng bảng gán — test so khớp). File đã chạy rồi → 0
// dòng. Cột "values" đã có sẵn (OGS-302) nên không cần câu trước db push.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS396_SQL_FILE = "prisma/sql/2026-12-30-ogs396-fin-working-file-type.sql";

/** Câu UPDATE của file SQL — giống hệt (test so khớp). */
export const OGS396_UPDATE = `UPDATE "office_working_file" SET "values" = "values" || jsonb_build_object('wfc_fin_type', CASE "values" ->> 'wfc_fin_group' WHEN 'wfo_fin_grp_tax' THEN 'wfo_fin_type_tax' WHEN 'wfo_fin_grp_contract' THEN 'wfo_fin_type_contract' WHEN 'wfo_fin_grp_invoice' THEN 'wfo_fin_type_invoice' WHEN 'wfo_fin_grp_bank' THEN 'wfo_fin_type_bank' ELSE 'wfo_fin_type_other' END) WHERE "area" = 'FINANCE' AND jsonb_typeof("values") = 'object' AND NOT ("values" ? 'wfc_fin_type');`;

/** Điều kiện chọn link của câu UPDATE (dùng chung cho câu xem trước). */
export const OGS396_WHERE = `f."area" = 'FINANCE' AND jsonb_typeof(f."values") = 'object' AND NOT (f."values" ? 'wfc_fin_type')`;

export const OGS396_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs396-fin-working-file-type",
    ticket: "OGS-396",
    title:
      "Gán Type cho link Working File Tài chính cũ theo Nhóm (Thuế → Tax, Hợp đồng → Contract, Hóa đơn → Invoice, Ngân hàng → Bank, trống / khác → Other) — giữ nguyên Nhóm, ID, URL, ngày tạo (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS396_SQL_FILE,
    field: {
      table: "office_working_file",
      column: "values",
      label: "Working File Tài chính · Type",
      pgType: "jsonb",
      codeColumn: "name",
      allowed: null,
      nullable: false,
    },
    proposalSql: `
      SELECT f."id"::text AS "id",
             left(f."name", 120)::text AS "code",
             CASE f."values" ->> 'wfc_fin_group'
               WHEN 'wfo_fin_grp_tax' THEN 'Nhóm: Thuế'
               WHEN 'wfo_fin_grp_contract' THEN 'Nhóm: Hợp đồng'
               WHEN 'wfo_fin_grp_invoice' THEN 'Nhóm: Hóa đơn'
               WHEN 'wfo_fin_grp_bank' THEN 'Nhóm: Ngân hàng'
               ELSE coalesce('Nhóm khác: ' || (f."values" ->> 'wfc_fin_group'), 'Nhóm: (trống)')
             END::text AS "old",
             CASE f."values" ->> 'wfc_fin_group'
               WHEN 'wfo_fin_grp_tax' THEN 'Type: Tax'
               WHEN 'wfo_fin_grp_contract' THEN 'Type: Contract'
               WHEN 'wfo_fin_grp_invoice' THEN 'Type: Invoice'
               WHEN 'wfo_fin_grp_bank' THEN 'Type: Bank'
               ELSE 'Type: Other'
             END::text AS "new",
             concat_ws(' · ', 'Thêm ngày ' || to_char(f."created_at" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'), left(f."url", 200)) AS "note"
        FROM "office_working_file" f
       WHERE ${OGS396_WHERE}
       ORDER BY f."created_at" ASC, f."id" ASC`,
  },
];
