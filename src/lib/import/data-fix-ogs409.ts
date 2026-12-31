// Mục CHỈ XEM TRƯỚC của OGS-409 (xoá khách nhập thử "Abc" CUS001, space FIN cũ) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng +
// câu SQL cố định). File prisma/sql/2026-12-31-ogs409-xoa-khach-thu-abc.sql tự chạy khi phát hành — KHÔNG sửa file đó sau khi đã chạy.
// Câu SELECT dưới đây dùng ĐÚNG chốt chặn của file (cùng điều kiện khách, cùng cách dò khoá ngoại, cùng luật "brief trống" — test so khớp):
//   - Dòng 1: khách Abc + kết luận file SQL sẽ làm gì (Xoá / Giữ nguyên vì có dữ liệu thật).
//   - Mỗi bảng đang trỏ tới khách (dò mọi khoá ngoại tới crm_customer, không liệt kê tay): số dòng, "Xoá cùng (tự sinh)" hay "CHẶN", tối đa
//     5 dòng mẫu (JSON rút gọn) để Anna xem đó là gì. Thêm bảng con của dữ liệu tự sinh (trừ phiên bản brief) nếu có dòng → CHẶN.
// Đếm động qua query_to_xml (chỉ chạy SELECT; lệnh xem trước chạy trong transaction READ ONLY). Khách đã xoá (file đã chạy) → 0 dòng.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS409_SQL_FILE = "prisma/sql/2026-12-31-ogs409-xoa-khach-thu-abc.sql";

export const OGS409_CUSTOMER_ID = "s105k7giumnohmn3c8530wf4";

/** Chốt chặn khách — giống hệt file SQL (test so khớp): đúng id, tên "Abc", mã CUS001. Không bao giờ chọn theo mã một mình. */
export const OGS409_TARGET_WHERE = `c."id" = 's105k7giumnohmn3c8530wf4' AND btrim(c."name") = 'Abc' AND c."code" = 'CUS001'`;

/** Dò mọi khoá ngoại trỏ tới crm_customer — giống hệt file SQL. */
export const OGS409_FK_WHERE = `con.contype = 'f' AND con.confrelid = '"crm_customer"'::regclass`;

/** Bảng con của dữ liệu tự sinh (bị xoá dây chuyền) — giống hệt file SQL; phiên bản brief đã kiểm trống riêng. */
export const OGS409_CHILD_FK_WHERE = `con.contype = 'f'
       AND con.confrelid IN ('"crm_customer_change_log"'::regclass, '"crm_customer_brief"'::regclass, '"crm_customer_brief_version"'::regclass)
       AND NOT (rel.relname = 'crm_customer_brief_version' AND prel.relname = 'crm_customer_brief')`;

/** Bảng dữ liệu hệ thống tự sinh khi tạo khách được xoá cùng (PO chốt Q2): lịch sử đổi thông tin / "tạo khách", brief trống. */
export const OGS409_AUTO_TABLES = ["crm_customer_change_log", "crm_customer_brief"] as const;

/** Nội dung HTML còn chữ không (bỏ thẻ, &nbsp;, khoảng trắng) — giống hệt file SQL. */
export const ogs409HasText = (expr: string) =>
  `regexp_replace(regexp_replace(coalesce(${expr}, ''), '<[^>]*>', '', 'g'), '(&nbsp;|&#160;|\\s|' || chr(160) || ')+', '', 'g') <> ''`;

/** Brief trống = bản hiện tại và mọi phiên bản đều không có chữ. `cid` = biểu thức id khách. */
const briefEmpty = (cid: string) => `NOT EXISTS (
           SELECT 1 FROM "crm_customer_brief" b
            WHERE b."customerId" = ${cid}
              AND ${ogs409HasText(`b."content"`)})
     AND NOT EXISTS (
           SELECT 1 FROM "crm_customer_brief_version" bv
             JOIN "crm_customer_brief" b ON b."id" = bv."briefId"
            WHERE b."customerId" = ${cid}
              AND ${ogs409HasText(`bv."content"`)})`;

/** Kết quả 1 câu đếm / lấy mẫu chạy động (query_to_xml → text). */
const xmlValue = (tag: string, query: string) =>
  `((xpath('/row/${tag}/text()', query_to_xml(${query}, false, true, '')))[1])::text`;
const unescapeXml = (expr: string) =>
  `replace(replace(replace(replace(replace(${expr}, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&apos;', ''''), '&amp;', '&')`;

const PROPOSAL_SQL = `
      SELECT "id", "code", "old", "new", "note" FROM (
      WITH target AS (
        SELECT c."id", c."name", c."code", c."status"::text AS "status", c."createdAt", s."name" AS "spaceName", s."key" AS "spaceKey",
               ${briefEmpty(`c."id"`)} AS "briefEmpty"
          FROM "crm_customer" c
          LEFT JOIN "space" s ON s."id" = c."spaceId"
         WHERE ${OGS409_TARGET_WHERE}
      ),
      fk AS (
        SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col, array_length(con.conkey, 1) AS ncols
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
         WHERE ${OGS409_FK_WHERE}
      ),
      child_fk AS (
        SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col,
               con.confrelid::regclass AS parent, prel.relname::text AS parent_name, patt.attname::text AS parent_col
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
          JOIN pg_class prel ON prel.oid = con.confrelid
          JOIN pg_attribute patt ON patt.attrelid = con.confrelid AND patt.attnum = con.confkey[1]
         WHERE ${OGS409_CHILD_FK_WHERE}
      ),
      direct AS (
        SELECT t."id" AS cid, fk.relname || '.' || fk.col AS "ref",
               (fk.ncols = 1 AND (fk.relname = '${OGS409_AUTO_TABLES[0]}' OR (fk.relname = '${OGS409_AUTO_TABLES[1]}' AND t."briefEmpty"))) AS "auto",
               ${xmlValue("n", `format('SELECT count(*) AS n FROM %s WHERE %I = %L', fk.tbl, fk.col, t."id")`)}::bigint AS n,
               ${xmlValue("s", `format('SELECT string_agg(left(row_to_json(x)::text, 300), '' | '') AS s FROM (SELECT * FROM %s WHERE %I = %L LIMIT 5) x', fk.tbl, fk.col, t."id")`)} AS sample
          FROM target t CROSS JOIN fk
      ),
      child AS (
        SELECT t."id" AS cid, cf.relname || '.' || cf.col || ' → ' || cf.parent_name AS "ref", false AS "auto",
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
      refs AS (
        SELECT * FROM direct WHERE n > 0
        UNION ALL
        SELECT * FROM child WHERE n > 0
      ),
      verdict AS (
        SELECT t."id" AS cid,
               coalesce(string_agg(r."ref" || ': ' || r.n, '; ' ORDER BY r."ref") FILTER (WHERE NOT r."auto"), '') AS "blocking",
               coalesce(string_agg(r."ref" || ': ' || r.n, '; ' ORDER BY r."ref") FILTER (WHERE r."auto"), '') AS "autoRefs"
          FROM target t LEFT JOIN refs r ON r.cid = t."id"
         GROUP BY t."id"
      )
        SELECT 0 AS ord, ''::text AS "ref",
               t."id"::text AS "id",
               t."code"::text AS "code",
               concat_ws(' · ', 'Khách ' || t."name", 'Không gian ' || coalesce(t."spaceName", '—') || coalesce(' (' || t."spaceKey" || ')', ''),
                         'Trạng thái ' || t."status", 'Tạo ' || to_char(t."createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'))::text AS "old",
               CASE WHEN v."blocking" = '' THEN 'Xoá khách (file SQL tự xoá khi phát hành)'
                    ELSE 'Giữ nguyên — có dữ liệu thật, file SQL bỏ qua không xoá' END::text AS "new",
               concat_ws(' · ',
                 CASE WHEN v."blocking" <> '' THEN 'Đang gắn (chặn xoá): ' || v."blocking" END,
                 CASE WHEN v."autoRefs" <> '' THEN 'Tự sinh, xoá cùng: ' || v."autoRefs" END,
                 CASE WHEN v."blocking" = '' AND v."autoRefs" = '' THEN 'Không bảng nào trỏ tới khách' END,
                 'Khách Couple TX cùng mã CUS001 không bị đụng')::text AS "note"
          FROM target t JOIN verdict v ON v.cid = t."id"
        UNION ALL
        SELECT 1 AS ord, r."ref",
               (r.cid || ' · ' || r."ref")::text AS "id",
               t."code"::text AS "code",
               (r."ref" || ': ' || r.n || ' dòng')::text AS "old",
               CASE WHEN r."auto" AND v."blocking" = '' THEN 'Xoá cùng khách (dữ liệu tự sinh)'
                    WHEN r."auto" THEN 'Giữ nguyên (khách không bị xoá) — dữ liệu tự sinh'
                    ELSE 'CHẶN xoá — giữ nguyên' END::text AS "new",
               nullif(left(${unescapeXml(`coalesce(r.sample, '')`)}, 1500), '')::text AS "note"
          FROM refs r JOIN target t ON t."id" = r.cid JOIN verdict v ON v.cid = r.cid
      ) rows
       ORDER BY ord ASC, "ref" ASC`;

export const OGS409_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs409-xoa-khach-thu-abc",
    ticket: "OGS-409",
    title:
      "Xoá khách nhập thử «Abc» (CUS001, space FIN cũ) — liệt kê mọi dữ liệu đang gắn; có dữ liệu thật thì file SQL không xoá (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS409_SQL_FILE,
    field: {
      table: "crm_customer",
      column: "id",
      label: "Khách hàng · Xoá khách",
      pgType: "varchar",
      codeColumn: "code",
      allowed: null,
      nullable: true,
    },
    proposalSql: PROPOSAL_SQL,
    proposalSqlBeforePush: PROPOSAL_SQL,
  },
];
