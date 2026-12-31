// Mục CHỈ XEM TRƯỚC của OGS-410 (tiếp OGS-409: xoá các nhãn của khách nhập thử "Abc" CUS001 rồi xoá khách) cho lệnh `npm run data:v63`
// (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định). File prisma/sql/2026-12-31-ogs410-xoa-khach-thu-abc-kem-nhan.sql tự chạy khi phát hành —
// KHÔNG sửa file đó sau khi đã chạy. Câu SELECT dưới đây dùng ĐÚNG chốt chặn của file (cùng điều kiện khách, cùng cách dò khoá ngoại tới
// crm_customer và customer_brand, cùng luật "brief trống" — test so khớp):
//   - Dòng 1: khách Abc + tên mọi nhãn + kết luận file SQL sẽ làm gì (Xoá nhãn + khách / Giữ nguyên vì có dữ liệu thật) + số dòng chặn.
//   - Mỗi nhãn của khách (kể cả đã ẩn): tên, đang dùng / đã ẩn, số dòng đang trỏ tới nhãn, Xoá hay CHẶN.
//   - Mỗi bảng đang trỏ tới khách / nhãn: số dòng, "Xoá cùng (tự sinh)" hay "CHẶN", tối đa 5 dòng mẫu (JSON rút gọn) để Anna xem đó là gì.
// Đếm động qua query_to_xml (chỉ chạy SELECT; lệnh xem trước chạy trong transaction READ ONLY). Khách đã xoá (file đã chạy) → 0 dòng.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";
import { OGS409_CHILD_FK_WHERE, OGS409_CUSTOMER_ID, OGS409_FK_WHERE, OGS409_TARGET_WHERE, ogs409HasText } from "@/lib/import/data-fix-ogs409";

export const OGS410_SQL_FILE = "prisma/sql/2026-12-31-ogs410-xoa-khach-thu-abc-kem-nhan.sql";

/** Cùng khách với OGS-409. */
export const OGS410_CUSTOMER_ID = OGS409_CUSTOMER_ID;

/** Chốt chặn khách — giống hệt file SQL và OGS-409: đúng id, tên "Abc", mã CUS001. Không bao giờ chọn theo mã một mình. */
export const OGS410_TARGET_WHERE = OGS409_TARGET_WHERE;

/** Dò mọi khoá ngoại trỏ tới crm_customer — giống hệt file SQL. */
export const OGS410_FK_WHERE = OGS409_FK_WHERE;

/** Bảng con của dữ liệu tự sinh (bị xoá dây chuyền) — giống hệt file SQL; phiên bản brief đã kiểm trống riêng. */
export const OGS410_CHILD_FK_WHERE = OGS409_CHILD_FK_WHERE;

/** Dò mọi khoá ngoại trỏ tới customer_brand (việc, họp, dự án, báo giá, phụ lục, kế hoạch ngân sách, brief, vận hành sàn, GMV…). */
export const OGS410_BRAND_FK_WHERE = `con.contype = 'f' AND con.confrelid = '"customer_brand"'::regclass`;

/** Bảng dữ liệu hệ thống tự sinh khi tạo khách được xoá cùng (như OGS-409): lịch sử đổi thông tin / "tạo khách", brief trống. */
export const OGS410_AUTO_TABLES = ["crm_customer_change_log", "crm_customer_brief"] as const;

/** Khoá ngoại nhãn → khách: không chặn ở bước khách, nhãn được kiểm riêng từng nhãn. */
export const OGS410_BRAND_TABLE = { table: "customer_brand", column: "customer_id" } as const;

/** Nội dung HTML còn chữ không — giống hệt file SQL (dùng chung với OGS-409). */
export const ogs410HasText = ogs409HasText;

/** Brief trống = bản hiện tại và mọi phiên bản đều không có chữ. `cid` = biểu thức id khách. */
const briefEmpty = (cid: string) => `NOT EXISTS (
           SELECT 1 FROM "crm_customer_brief" b
            WHERE b."customerId" = ${cid}
              AND ${ogs410HasText(`b."content"`)})
     AND NOT EXISTS (
           SELECT 1 FROM "crm_customer_brief_version" bv
             JOIN "crm_customer_brief" b ON b."id" = bv."briefId"
            WHERE b."customerId" = ${cid}
              AND ${ogs410HasText(`bv."content"`)})`;

/** Kết quả 1 câu đếm / lấy mẫu chạy động (query_to_xml → text). */
const xmlValue = (tag: string, query: string) =>
  `((xpath('/row/${tag}/text()', query_to_xml(${query}, false, true, '')))[1])::text`;
const unescapeXml = (expr: string) =>
  `replace(replace(replace(replace(replace(${expr}, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&apos;', ''''), '&amp;', '&')`;

/** Tối đa 5 dòng mẫu (JSON rút gọn) — `from` / `where` là mẫu format(), `args` = tham số của format(). */
const sampleOf = (from: string, where: string, args: string) =>
  xmlValue("s", `format('SELECT string_agg(left(row_to_json(x)::text, 300), '' | '') AS s FROM (SELECT * FROM ${from} WHERE ${where} LIMIT 5) x', ${args})`);

const PROPOSAL_SQL = `
      SELECT "id", "code", "old", "new", "note" FROM (
      WITH target AS (
        SELECT c."id", c."name", c."code", c."status"::text AS "status", c."createdAt", s."name" AS "spaceName", s."key" AS "spaceKey",
               ${briefEmpty(`c."id"`)} AS "briefEmpty"
          FROM "crm_customer" c
          LEFT JOIN "space" s ON s."id" = c."spaceId"
         WHERE ${OGS410_TARGET_WHERE}
      ),
      brand AS (
        SELECT t."id" AS cid, b."id", b."name", b."archived_at", b."created_at"
          FROM target t JOIN "customer_brand" b ON b."customer_id" = t."id"
      ),
      fk AS (
        SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col, array_length(con.conkey, 1) AS ncols
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
         WHERE ${OGS410_FK_WHERE}
      ),
      child_fk AS (
        SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col,
               con.confrelid::regclass AS parent, prel.relname::text AS parent_name, patt.attname::text AS parent_col
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
          JOIN pg_class prel ON prel.oid = con.confrelid
          JOIN pg_attribute patt ON patt.attrelid = con.confrelid AND patt.attnum = con.confkey[1]
         WHERE ${OGS410_CHILD_FK_WHERE}
      ),
      brand_fk AS (
        SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col, patt.attname::text AS parent_col
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
          JOIN pg_attribute patt ON patt.attrelid = con.confrelid AND patt.attnum = con.confkey[1]
         WHERE ${OGS410_BRAND_FK_WHERE}
      ),
      direct AS (
        SELECT t."id" AS cid, NULL::text AS bid, fk.relname || '.' || fk.col AS "ref",
               CASE WHEN fk.ncols = 1 AND fk.relname = '${OGS410_AUTO_TABLES[0]}' THEN 'auto'
                    WHEN fk.ncols = 1 AND fk.relname = '${OGS410_AUTO_TABLES[1]}' AND t."briefEmpty" THEN 'auto'
                    WHEN fk.ncols = 1 AND fk.relname = '${OGS410_BRAND_TABLE.table}' AND fk.col = '${OGS410_BRAND_TABLE.column}' THEN 'brand'
                    ELSE 'block' END AS "kind",
               ${xmlValue("n", `format('SELECT count(*) AS n FROM %s WHERE %I = %L', fk.tbl, fk.col, t."id")`)}::bigint AS n,
               ${sampleOf("%s", "%I = %L", `fk.tbl, fk.col, t."id"`)} AS sample
          FROM target t CROSS JOIN fk
      ),
      child AS (
        SELECT t."id" AS cid, NULL::text AS bid, cf.relname || '.' || cf.col || ' → ' || cf.parent_name AS "ref", 'block' AS "kind",
               ${xmlValue(
                 "n",
                 `CASE WHEN cf.parent_name = 'crm_customer_brief_version'
                    THEN format('SELECT count(*) AS n FROM %s t WHERE t.%I IN (SELECT bv.%I FROM "crm_customer_brief_version" bv JOIN "crm_customer_brief" b ON b."id" = bv."briefId" WHERE b."customerId" = %L)', cf.tbl, cf.col, cf.parent_col, t."id")
                    ELSE format('SELECT count(*) AS n FROM %s t WHERE t.%I IN (SELECT p.%I FROM %s p WHERE p."customerId" = %L)', cf.tbl, cf.col, cf.parent_col, cf.parent, t."id")
                  END`,
               )}::bigint AS n,
               NULL::text AS sample
          FROM target t CROSS JOIN child_fk cf
      ),
      brand_ref AS (
        SELECT b.cid, b."id" AS bid, 'nhãn «' || b."name" || '» ← ' || bf.relname || '.' || bf.col AS "ref", 'block' AS "kind",
               ${xmlValue("n", `format('SELECT count(*) AS n FROM %s t WHERE t.%I = (SELECT p.%I FROM "customer_brand" p WHERE p."id" = %L)', bf.tbl, bf.col, bf.parent_col, b."id")`)}::bigint AS n,
               ${sampleOf("%s t", `t.%I = (SELECT p.%I FROM "customer_brand" p WHERE p."id" = %L)`, `bf.tbl, bf.col, bf.parent_col, b."id"`)} AS sample
          FROM brand b CROSS JOIN brand_fk bf
      ),
      refs AS (
        SELECT * FROM direct WHERE n > 0 AND "kind" <> 'brand'
        UNION ALL
        SELECT * FROM child WHERE n > 0
        UNION ALL
        SELECT * FROM brand_ref WHERE n > 0
      ),
      verdict AS (
        SELECT t."id" AS cid,
               coalesce(string_agg(r."ref" || ': ' || r.n, '; ' ORDER BY r."ref") FILTER (WHERE r."kind" = 'block'), '') AS "blocking",
               coalesce(sum(r.n) FILTER (WHERE r."kind" = 'block'), 0) AS "blockRows",
               coalesce(string_agg(r."ref" || ': ' || r.n, '; ' ORDER BY r."ref") FILTER (WHERE r."kind" = 'auto'), '') AS "autoRefs",
               (SELECT string_agg(b."name" || CASE WHEN b."archived_at" IS NOT NULL THEN ' (đã ẩn)' ELSE '' END, ', ' ORDER BY b."created_at", b."id")
                  FROM brand b WHERE b.cid = t."id") AS "brandNames"
          FROM target t LEFT JOIN refs r ON r.cid = t."id"
         GROUP BY t."id"
      )
        SELECT 0 AS ord, ''::text AS "ref",
               t."id"::text AS "id",
               t."code"::text AS "code",
               concat_ws(' · ', 'Khách ' || t."name", 'Không gian ' || coalesce(t."spaceName", '—') || coalesce(' (' || t."spaceKey" || ')', ''),
                         'Trạng thái ' || t."status", 'Tạo ' || to_char(t."createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'),
                         'Nhãn: ' || coalesce(v."brandNames", 'không có'))::text AS "old",
               CASE WHEN v."blocking" = '' THEN 'Xoá các nhãn rồi xoá khách (file SQL tự xoá khi phát hành)'
                    ELSE 'Giữ nguyên — có dữ liệu thật, file SQL không xoá nhãn nào, không xoá khách' END::text AS "new",
               concat_ws(' · ',
                 CASE WHEN v."blocking" <> '' THEN 'Số dòng chặn: ' || v."blockRows" || ' — ' || v."blocking" END,
                 CASE WHEN v."autoRefs" <> '' THEN 'Tự sinh, xoá cùng: ' || v."autoRefs" END,
                 CASE WHEN v."blocking" = '' AND v."autoRefs" = '' THEN 'Ngoài nhãn, không bảng nào trỏ tới khách' END,
                 'Khách Couple TX cùng mã CUS001 và nhãn của khách khác không bị đụng')::text AS "note"
          FROM target t JOIN verdict v ON v.cid = t."id"
        UNION ALL
        SELECT 1 AS ord, to_char(b."created_at", 'YYYYMMDDHH24MISSMS') || b."id" AS "ref",
               b."id"::text AS "id",
               t."code"::text AS "code",
               concat_ws(' · ', 'Nhãn «' || b."name" || '»', CASE WHEN b."archived_at" IS NOT NULL THEN 'Đã ẩn' ELSE 'Đang dùng' END,
                         'Tạo ' || to_char(b."created_at" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'))::text AS "old",
               CASE WHEN v."blocking" = '' THEN 'Xoá nhãn (file SQL tự xoá cùng khách khi phát hành)'
                    WHEN br.n > 0 THEN 'CHẶN xoá — nhãn có dữ liệu, giữ nguyên'
                    ELSE 'Giữ nguyên — chỗ khác có dữ liệu nên file SQL không xoá gì' END::text AS "new",
               CASE WHEN br.n > 0 THEN 'Số dòng trỏ tới nhãn: ' || br.n || ' — ' || br.refs ELSE 'Không bảng nào trỏ tới nhãn' END::text AS "note"
          FROM brand b
          JOIN target t ON t."id" = b.cid
          JOIN verdict v ON v.cid = b.cid
          LEFT JOIN LATERAL (
            SELECT coalesce(sum(r.n), 0) AS n, string_agg(r."ref" || ': ' || r.n, '; ' ORDER BY r."ref") AS refs
              FROM refs r WHERE r.bid = b."id"
          ) br ON true
        UNION ALL
        SELECT 2 AS ord, r."ref",
               (coalesce(r.bid, r.cid) || ' · ' || r."ref")::text AS "id",
               t."code"::text AS "code",
               (r."ref" || ': ' || r.n || ' dòng')::text AS "old",
               CASE WHEN r."kind" = 'auto' AND v."blocking" = '' THEN 'Xoá cùng khách (dữ liệu tự sinh)'
                    WHEN r."kind" = 'auto' THEN 'Giữ nguyên (khách không bị xoá) — dữ liệu tự sinh'
                    ELSE 'CHẶN xoá — giữ nguyên' END::text AS "new",
               nullif(left(${unescapeXml(`coalesce(r.sample, '')`)}, 1500), '')::text AS "note"
          FROM refs r JOIN target t ON t."id" = r.cid JOIN verdict v ON v.cid = r.cid
      ) rows
       ORDER BY ord ASC, "ref" ASC`;

export const OGS410_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs410-xoa-khach-thu-abc-kem-nhan",
    ticket: "OGS-410",
    title:
      "Xoá các nhãn của khách nhập thử «Abc» (CUS001, space FIN cũ) rồi xoá khách — liệt kê tên nhãn và mọi dữ liệu đang gắn; có dữ liệu thật thì file SQL không xoá gì (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS410_SQL_FILE,
    field: {
      table: "customer_brand",
      column: "id",
      label: "Nhãn của khách · Xoá nhãn + khách",
      pgType: "varchar",
      codeColumn: null,
      allowed: null,
      nullable: true,
    },
    proposalSql: PROPOSAL_SQL,
    proposalSqlBeforePush: PROPOSAL_SQL,
  },
];
