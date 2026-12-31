// Mục CHỈ XEM TRƯỚC của OGS-429 (màn sửa mẫu E-commerce) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định).
// File prisma/sql/2026-12-31-ogs429-template-edit.sql tự chạy khi phát hành: ghi nguồn = code + mã bản code (seed-data.ts codeKey) cho các
// phiên bản mẫu ĐÃ NẠP trước OGS-429 (UGC Booking v1, Vận hành tuần & sale v1, Social v1, Cross-border v1, E-commerce · Vận hành v1, v2,
// Khởi động v1) — để seed mới (nhận bản code theo mã) không nạp lại chúng thành phiên bản mới. KHÔNG sửa file đó. Câu SELECT dưới đây liệt
// kê ĐÚNG các phiên bản câu UPDATE sẽ đổi (cùng bảng mã, cùng điều kiện — test so khớp). File đã chạy rồi → 0 dòng. Cột source / code_key do
// db push tạo → có câu trước db push (giá trị cũ = giá trị db push điền: nguồn "code", mã trống).

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS429_SQL_FILE = "prisma/sql/2026-12-31-ogs429-template-edit.sql";

/** Bảng (tên mẫu, số phiên bản, mã bản code) — giống hệt khối VALUES của file SQL (test so khớp). */
export const OGS429_VALUES = `(VALUES
    ('UGC Booking', 1, 'ugc-booking@1'),
    ('E-commerce · Vận hành tuần & sale', 1, 'ecom-weekly-sale@1'),
    ('Social Commerce / DTC · Tracking & đối soát', 1, 'social-dtc@1'),
    ('Cross-border · Go/No-go', 1, 'cross-border@1'),
    ('E-commerce · Vận hành', 1, 'ecom-ops@1'),
    ('E-commerce · Vận hành', 2, 'ecom-ops@2'),
    ('E-commerce · Khởi động, ra mắt, bàn giao', 1, 'ecom-launch@1')
  ) AS m(name, version, code_key)`;

/** Điều kiện chọn phiên bản của câu UPDATE (bí danh v = phiên bản, t = mẫu, m = bảng mã). */
export const OGS429_WHERE = `v."templateId" = t."id"
  AND t."name" = m.name
  AND v."version" = m.version
  AND v."code_key" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "process_template_version" x WHERE x."code_key" = m.code_key)`;

const NOTE = `concat_ws(' · ', 'Nạp ngày ' || to_char(v."createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'), nullif(left(btrim(v."loaded_by"), 120), ''))`;

export const OGS429_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs429-template-version-code-key",
    ticket: "OGS-429",
    title:
      "Ghi nguồn = code + mã bản code cho các phiên bản mẫu đã nạp trước OGS-429 (để lần phát hành sau không nạp lại thành phiên bản mới) — không đổi nội dung mẫu, số phiên bản, bản đang dùng (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS429_SQL_FILE,
    field: {
      table: "process_template_version",
      column: "code_key",
      label: "Phiên bản mẫu quy trình · Mã bản code",
      pgType: "text",
      codeColumn: null,
      allowed: null,
      nullable: true,
    },
    proposalSql: `
      SELECT v."id"::text AS "id",
             (t."name" || ' · v' || v."version")::text AS "code",
             ('Nguồn: ' || v."source" || ' · Mã bản code: (trống)')::text AS "old",
             ('Nguồn: code · Mã bản code: ' || m.code_key)::text AS "new",
             ${NOTE} AS "note"
        FROM "process_template_version" v, "process_template" t,
             ${OGS429_VALUES}
       WHERE ${OGS429_WHERE}
       ORDER BY t."name" ASC, v."version" ASC`,
    proposalSqlBeforePush: `
      SELECT v."id"::text AS "id",
             (t."name" || ' · v' || v."version")::text AS "code",
             'Nguồn: code (db push điền) · Mã bản code: (trống)'::text AS "old",
             ('Nguồn: code · Mã bản code: ' || m.code_key)::text AS "new",
             ${NOTE} AS "note"
        FROM "process_template_version" v, "process_template" t,
             ${OGS429_VALUES}
       WHERE v."templateId" = t."id" AND t."name" = m.name AND v."version" = m.version
       ORDER BY t."name" ASC, v."version" ASC`,
  },
];
