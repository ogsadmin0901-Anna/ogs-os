// Mục CHỈ XEM TRƯỚC của OGS-411 (tiếp OGS-410: xoá việc thử gắn nhãn «asdasa», rồi xoá nhãn «asdasa» và khách nhập thử "Abc" CUS001) cho
// lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định). File prisma/sql/2026-12-31-ogs411-xoa-viec-thu-nhan-asdasa.sql tự
// chạy khi phát hành — KHÔNG sửa file đó sau khi đã chạy. Câu SELECT dưới đây dùng ĐÚNG chốt chặn của file (cùng điều kiện khách / nhãn, cùng
// cách dò khoá ngoại tới work_item, crm_customer, customer_brand, cùng danh sách dòng tự sinh, cùng luật "brief trống" — test so khớp):
//   - Dòng 1: nhãn asdasa + khách Abc + mã, tiêu đề mọi việc gắn nhãn + kết luận file SQL sẽ làm gì + chỗ đang chặn.
//   - Mỗi việc gắn nhãn (kể cả đã xoá mềm): mã, tiêu đề, không gian, có gắn khách Abc không, Xoá hay CHẶN.
//   - Mỗi bảng đang trỏ tới việc / khách / nhãn: số dòng, "Xoá cùng (tự sinh)" hay "CHẶN", tối đa 5 dòng mẫu (JSON rút gọn) để Anna xem.
// Đếm động qua query_to_xml (chỉ chạy SELECT; lệnh xem trước chạy trong transaction READ ONLY). Khách / nhãn đã xoá (file đã chạy) → 0 dòng.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";
import { OGS409_CHILD_FK_WHERE, OGS409_CUSTOMER_ID, OGS409_FK_WHERE, OGS409_TARGET_WHERE, ogs409HasText } from "@/lib/import/data-fix-ogs409";
import { OGS410_BRAND_FK_WHERE } from "@/lib/import/data-fix-ogs410";

export const OGS411_SQL_FILE = "prisma/sql/2026-12-31-ogs411-xoa-viec-thu-nhan-asdasa.sql";

/** Cùng khách với OGS-409 / OGS-410. */
export const OGS411_CUSTOMER_ID = OGS409_CUSTOMER_ID;
export const OGS411_BRAND_ID = "huqdtg5b39zqcdvg9tkeq923";

/** Chốt chặn khách — giống hệt file SQL và OGS-409: đúng id, tên "Abc", mã CUS001. Không bao giờ chọn theo mã một mình. */
export const OGS411_TARGET_WHERE = OGS409_TARGET_WHERE;

/** Chốt chặn nhãn — giống hệt file SQL: đúng id, tên "asdasa", thuộc khách Abc. */
export const OGS411_BRAND_WHERE = `b."id" = 'huqdtg5b39zqcdvg9tkeq923' AND btrim(b."name") = 'asdasa' AND b."customer_id" = 's105k7giumnohmn3c8530wf4'`;

/** Mã việc như trên giao diện: TASK-#### (task_code), chưa đánh số → KEY-n. `w` = work_item, `s` = space. */
export const OGS411_ITEM_CODE = `coalesce(w."task_code", s."key" || '-' || w."taskNumber", w."id")`;

/** Dò mọi khoá ngoại trỏ tới work_item — giống hệt file SQL. */
export const OGS411_WORK_ITEM_FK_WHERE = `con.contype = 'f' AND con.confrelid = '"work_item"'::regclass`;

/**
 * Dòng hệ thống tự sinh được xoá cùng việc (PO chốt Q1): lịch sử hoạt động / đổi trường, lịch sử sprint, thứ tự cá nhân, thông báo, dòng gắn
 * khách–việc. Người theo dõi: không có bảng riêng, tạo việc không tự thêm dòng nào (src/lib/work-item-create.ts writeWorkItem).
 */
export const OGS411_AUTO_FKS = [
  ["task_activity", "workItemId"],
  ["work_item_sprint", "workItemId"],
  ["user_work_item_order", "work_item_id"],
  ["notification", "work_item_id"],
  ["crm_customer_work_item", "workItemId"],
] as const;

/** `(bảng, cột) IN (...)` của dòng tự sinh — giống hệt file SQL. */
export const OGS411_AUTO_IN = `IN (${OGS411_AUTO_FKS.map(([t, c]) => `('${t}', '${c}')`).join(", ")})`;

/** Bảng con của dòng tự sinh: khoá ngoại tới bảng tự sinh + cột việc của bảng đó (pw) — giống hệt file SQL. */
export const OGS411_AUTO_CHILD_JOIN = `JOIN pg_constraint pcon ON pcon.contype = 'f' AND pcon.conrelid = con.confrelid AND pcon.confrelid = '"work_item"'::regclass
        JOIN pg_attribute pw ON pw.attrelid = pcon.conrelid AND pw.attnum = pcon.conkey[1]`;

/** Cột "dòng của chính việc" (xoá cùng việc) — không tính khi đếm dữ liệu trỏ tới khách / nhãn. Giống hệt file SQL. */
export const OGS411_GONE_COL = `CASE rel.relname WHEN 'work_item' THEN 'id' WHEN 'crm_customer_work_item' THEN 'workItemId' END`;

/** Bảng dữ liệu tự sinh khi tạo khách được xoá cùng (như OGS-409 / OGS-410). */
export const OGS411_CUSTOMER_AUTO_TABLES = ["crm_customer_change_log", "crm_customer_brief"] as const;

/** Nội dung HTML còn chữ không — giống hệt file SQL (dùng chung với OGS-409). */
export const ogs411HasText = ogs409HasText;

/** Brief trống = bản hiện tại và mọi phiên bản đều không có chữ. `cid` = biểu thức id khách. */
const briefEmpty = (cid: string) => `NOT EXISTS (
           SELECT 1 FROM "crm_customer_brief" b
            WHERE b."customerId" = ${cid}
              AND ${ogs411HasText(`b."content"`)})
     AND NOT EXISTS (
           SELECT 1 FROM "crm_customer_brief_version" bv
             JOIN "crm_customer_brief" b ON b."id" = bv."briefId"
            WHERE b."customerId" = ${cid}
              AND ${ogs411HasText(`bv."content"`)})`;

/** Kết quả 1 câu chạy động (query_to_xml → text). */
const xmlValue = (tag: string, query: string) =>
  `((xpath('/row/${tag}/text()', query_to_xml(${query}, false, true, '')))[1])::text`;
const unescapeXml = (expr: string) =>
  `replace(replace(replace(replace(replace(${expr}, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&apos;', ''''), '&amp;', '&')`;

/** `cond` = biểu thức text "<bảng> t WHERE …" — số dòng và tối đa 5 dòng mẫu (JSON rút gọn). */
const countOf = (cond: string) => `${xmlValue("n", `'SELECT count(*) AS n FROM ' || ${cond}`)}::bigint`;
const samplesOf = (cond: string) =>
  xmlValue("s", `'SELECT string_agg(left(row_to_json(x)::text, 300), '' | '') AS s FROM (SELECT t.* FROM ' || ${cond} || ' LIMIT 5) x'`);

/** Bỏ dòng của chính việc (xoá cùng) khi đếm dữ liệu trỏ tới khách / nhãn. */
const goneClause = (goneCol: string, wid: string) =>
  `CASE WHEN ${goneCol} IS NOT NULL THEN format(' AND t.%I IS DISTINCT FROM %L', ${goneCol}, ${wid}) ELSE '' END`;

const itemLabel = (i: string) => `'việc ' || ${i}."code" || ' «' || ${i}."title" || '»'`;

const PROPOSAL_SQL = `
      SELECT "id", "code", "old", "new", "note" FROM (
      WITH target AS (
        SELECT c."id", c."name", c."code", ${briefEmpty(`c."id"`)} AS "briefEmpty"
          FROM "crm_customer" c
         WHERE ${OGS411_TARGET_WHERE}
      ),
      brand AS (
        SELECT t."id" AS cid, b."id", b."name", b."archived_at", b."created_at"
          FROM target t JOIN "customer_brand" b ON b."customer_id" = t."id"
         WHERE ${OGS411_BRAND_WHERE}
      ),
      item AS (
        SELECT w."id", ${OGS411_ITEM_CODE} AS "code", w."title", w."deleted_at", w."createdAt",
               s."name" AS "spaceName", s."key" AS "spaceKey",
               EXISTS (SELECT 1 FROM "crm_customer_work_item" l WHERE l."workItemId" = w."id" AND l."customerId" = b.cid) AS "linked",
               (SELECT string_agg(DISTINCT o."cid", ', ') FROM (
                  SELECT l."customerId" AS "cid" FROM "crm_customer_work_item" l WHERE l."workItemId" = w."id" AND l."customerId" <> b.cid
                  UNION SELECT w."customerId" WHERE w."customerId" IS NOT NULL AND w."customerId" <> b.cid) o) AS "others"
          FROM brand b
          JOIN "work_item" w ON w."brand_id" = b."id"
          LEFT JOIN "space" s ON s."id" = w."spaceId"
      ),
      one AS (
        SELECT count(*) AS n,
               CASE WHEN count(*) = 1 THEN min(i."id") END AS wid,
               CASE WHEN count(*) = 1 THEN min(${itemLabel("i")}) END AS wlabel,
               coalesce(string_agg(i."code" || ' «' || i."title" || '»' || CASE WHEN i."deleted_at" IS NOT NULL THEN ' (đã xoá mềm)' ELSE '' END, ', '
                                   ORDER BY i."code", i."id"), '') AS "itemText"
          FROM item i
      ),
      gate AS (
        SELECT 'khách Abc còn nhãn khác «' || b."name" || '» (' || b."id" || ')' AS "label"
          FROM brand x JOIN "customer_brand" b ON b."customer_id" = x.cid AND b."id" <> x."id"
        UNION ALL
        SELECT 'có ' || o.n || ' việc gắn nhãn asdasa (chỉ được 1): ' || o."itemText" FROM brand x CROSS JOIN one o WHERE o.n > 1
        UNION ALL
        SELECT ${itemLabel("i")} || ' không gắn khách Abc' FROM one o JOIN item i ON i."id" = o.wid WHERE NOT i."linked"
        UNION ALL
        SELECT ${itemLabel("i")} || ' còn gắn khách khác (' || i."others" || ')' FROM one o JOIN item i ON i."id" = o.wid WHERE i."others" IS NOT NULL
      ),
      wi_fk AS (
        SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col,
               (array_length(con.conkey, 1) = 1 AND (rel.relname::text, att.attname::text) ${OGS411_AUTO_IN}) AS "auto"
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
         WHERE ${OGS411_WORK_ITEM_FK_WHERE}
      ),
      wi_child_fk AS (
        SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col,
               con.confrelid::regclass AS parent, prel.relname::text AS parent_name, patt.attname::text AS parent_col, pw.attname::text AS parent_wcol
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
          JOIN pg_class prel ON prel.oid = con.confrelid
          JOIN pg_attribute patt ON patt.attrelid = con.confrelid AND patt.attnum = con.confkey[1]
          ${OGS411_AUTO_CHILD_JOIN}
         WHERE con.contype = 'f'
           AND (prel.relname::text, pw.attname::text) ${OGS411_AUTO_IN}
      ),
      fk AS (
        SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col, array_length(con.conkey, 1) AS ncols,
               ${OGS411_GONE_COL} AS gone_col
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
      brand_fk AS (
        SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col, patt.attname::text AS parent_col,
               ${OGS411_GONE_COL} AS gone_col
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
          JOIN pg_attribute patt ON patt.attrelid = con.confrelid AND patt.attnum = con.confkey[1]
         WHERE ${OGS410_BRAND_FK_WHERE}
      ),
      item_ref AS (
        SELECT 'item' AS src, o.wid AS oid, o.wlabel || ' ← ' || f.relname || '.' || f.col AS "ref",
               CASE WHEN f."auto" THEN 'auto' ELSE 'block' END AS "kind", ${countOf("q.cond")} AS n, ${samplesOf("q.cond")} AS sample
          FROM one o CROSS JOIN wi_fk f
          CROSS JOIN LATERAL (SELECT format('%s t WHERE t.%I = %L', f.tbl, f.col, o.wid) AS cond) q
         WHERE o.wid IS NOT NULL
      ),
      item_child AS (
        SELECT 'item' AS src, o.wid AS oid, o.wlabel || ' ← ' || cf.relname || '.' || cf.col || ' → ' || cf.parent_name AS "ref",
               'block' AS "kind", ${countOf("q.cond")} AS n, ${samplesOf("q.cond")} AS sample
          FROM one o CROSS JOIN wi_child_fk cf
          CROSS JOIN LATERAL (SELECT format('%s t WHERE t.%I IN (SELECT p.%I FROM %s p WHERE p.%I = %L)', cf.tbl, cf.col, cf.parent_col, cf.parent, cf.parent_wcol, o.wid) AS cond) q
         WHERE o.wid IS NOT NULL
      ),
      direct AS (
        SELECT 'customer' AS src, t."id" AS oid, 'khách Abc ← ' || fk.relname || '.' || fk.col AS "ref",
               CASE WHEN fk.ncols = 1 AND fk.relname = '${OGS411_CUSTOMER_AUTO_TABLES[0]}' THEN 'auto'
                    WHEN fk.ncols = 1 AND fk.relname = '${OGS411_CUSTOMER_AUTO_TABLES[1]}' AND t."briefEmpty" THEN 'auto'
                    WHEN fk.ncols = 1 AND fk.relname = 'customer_brand' AND fk.col = 'customer_id' THEN 'brand'
                    ELSE 'block' END AS "kind",
               ${countOf("q.cond")} AS n, ${samplesOf("q.cond")} AS sample
          FROM brand x JOIN target t ON t."id" = x.cid CROSS JOIN one o CROSS JOIN fk
          CROSS JOIN LATERAL (SELECT format('%s t WHERE t.%I = %L', fk.tbl, fk.col, t."id") || ${goneClause("fk.gone_col", "o.wid")} AS cond) q
      ),
      child AS (
        SELECT 'customer' AS src, t."id" AS oid, 'khách Abc ← ' || cf.relname || '.' || cf.col || ' → ' || cf.parent_name AS "ref",
               'block' AS "kind", ${countOf("q.cond")} AS n, NULL::text AS sample
          FROM brand x JOIN target t ON t."id" = x.cid CROSS JOIN child_fk cf
          CROSS JOIN LATERAL (SELECT CASE WHEN cf.parent_name = 'crm_customer_brief_version'
                    THEN format('%s t WHERE t.%I IN (SELECT bv.%I FROM "crm_customer_brief_version" bv JOIN "crm_customer_brief" b ON b."id" = bv."briefId" WHERE b."customerId" = %L)', cf.tbl, cf.col, cf.parent_col, t."id")
                    ELSE format('%s t WHERE t.%I IN (SELECT p.%I FROM %s p WHERE p."customerId" = %L)', cf.tbl, cf.col, cf.parent_col, cf.parent, t."id")
                  END AS cond) q
      ),
      brand_ref AS (
        SELECT 'brand' AS src, x."id" AS oid, 'nhãn «' || x."name" || '» ← ' || bf.relname || '.' || bf.col AS "ref", 'block' AS "kind",
               ${countOf("q.cond")} AS n, ${samplesOf("q.cond")} AS sample
          FROM brand x CROSS JOIN one o CROSS JOIN brand_fk bf
          CROSS JOIN LATERAL (SELECT format('%s t WHERE t.%I = (SELECT p.%I FROM "customer_brand" p WHERE p."id" = %L)', bf.tbl, bf.col, bf.parent_col, x."id")
                                     || ${goneClause("bf.gone_col", "o.wid")} AS cond) q
      ),
      refs AS (
        SELECT src, oid, "ref", "kind", n, sample, "ref" || ': ' || n AS "label" FROM (
          SELECT * FROM item_ref WHERE n > 0
          UNION ALL
          SELECT * FROM item_child WHERE n > 0
          UNION ALL
          SELECT * FROM direct WHERE n > 0 AND "kind" <> 'brand'
          UNION ALL
          SELECT * FROM child WHERE n > 0
          UNION ALL
          SELECT * FROM brand_ref WHERE n > 0
        ) r
        UNION ALL
        SELECT 'gate', NULL, g."label", 'block', 1, NULL, g."label" FROM gate g
      ),
      verdict AS (
        SELECT coalesce(string_agg(r."label", '; ' ORDER BY r.src = 'gate' DESC, r."ref") FILTER (WHERE r."kind" = 'block'), '') AS "blocking",
               coalesce(string_agg(r."label", '; ' ORDER BY r."ref") FILTER (WHERE r."kind" = 'auto'), '') AS "autoRefs"
          FROM brand x LEFT JOIN refs r ON true
      )
        SELECT 0 AS ord, ''::text AS "ref",
               x."id"::text AS "id",
               t."code"::text AS "code",
               concat_ws(' · ', 'Nhãn «' || x."name" || '»' || CASE WHEN x."archived_at" IS NOT NULL THEN ' (đã ẩn)' ELSE '' END,
                         'Khách ' || t."name" || ' (' || t."code" || ')',
                         'Việc gắn nhãn: ' || coalesce(nullif(o."itemText", ''), 'không có'))::text AS "old",
               CASE WHEN v."blocking" = '' THEN 'Xoá việc + nhãn + khách (file SQL tự xoá khi phát hành)'
                    ELSE 'Giữ nguyên — chưa qua chốt, file SQL không xoá gì' END::text AS "new",
               concat_ws(' · ',
                 CASE WHEN v."blocking" <> '' THEN 'Đang chặn: ' || v."blocking" END,
                 CASE WHEN v."autoRefs" <> '' THEN 'Tự sinh, xoá cùng: ' || v."autoRefs" END,
                 'Khách Couple TX cùng mã CUS001, việc và nhãn khác không bị đụng')::text AS "note"
          FROM brand x JOIN target t ON t."id" = x.cid CROSS JOIN one o CROSS JOIN verdict v
        UNION ALL
        SELECT 1 AS ord, i."code" || i."id" AS "ref",
               i."id"::text AS "id",
               i."code"::text AS "code",
               concat_ws(' · ', 'Việc «' || i."title" || '»', 'Không gian ' || coalesce(i."spaceName", '—') || coalesce(' (' || i."spaceKey" || ')', ''),
                         CASE WHEN i."deleted_at" IS NOT NULL THEN 'Đã xoá mềm (thùng rác)' ELSE 'Đang dùng' END,
                         'Tạo ' || to_char(i."createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'),
                         CASE WHEN i."linked" THEN 'Gắn khách Abc' ELSE 'KHÔNG gắn khách Abc' END)::text AS "old",
               CASE WHEN v."blocking" = '' THEN 'Xoá hẳn việc (file SQL tự xoá khi phát hành)'
                    ELSE 'Giữ nguyên — chưa qua chốt, file SQL không xoá gì' END::text AS "new",
               coalesce((SELECT 'Chặn ở việc: ' || string_agg(r."label", '; ' ORDER BY r."ref") FROM refs r WHERE r.src = 'item' AND r.oid = i."id" AND r."kind" = 'block'),
                        'Việc chỉ có dữ liệu tự sinh')::text AS "note"
          FROM item i CROSS JOIN verdict v
        UNION ALL
        SELECT 2 AS ord, r."ref",
               (r.oid || ' · ' || r."ref")::text AS "id",
               t."code"::text AS "code",
               (r."ref" || ': ' || r.n || ' dòng')::text AS "old",
               CASE WHEN r."kind" = 'auto' AND v."blocking" = '' THEN 'Xoá cùng (dữ liệu tự sinh)'
                    WHEN r."kind" = 'auto' THEN 'Giữ nguyên (không xoá gì) — dữ liệu tự sinh'
                    ELSE 'CHẶN xoá — giữ nguyên' END::text AS "new",
               nullif(left(${unescapeXml(`coalesce(r.sample, '')`)}, 1500), '')::text AS "note"
          FROM refs r CROSS JOIN brand x JOIN target t ON t."id" = x.cid CROSS JOIN verdict v
         WHERE r.src <> 'gate'
      ) rows
       ORDER BY ord ASC, "ref" ASC`;

export const OGS411_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs411-xoa-viec-thu-nhan-asdasa",
    ticket: "OGS-411",
    title:
      "Xoá việc thử gắn nhãn «asdasa», rồi xoá nhãn «asdasa» và khách nhập thử «Abc» (CUS001) — liệt kê mã, tiêu đề việc và mọi dữ liệu đang gắn; chưa qua chốt thì file SQL không xoá gì (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS411_SQL_FILE,
    field: {
      table: "work_item",
      column: "id",
      label: "Việc gắn nhãn asdasa · Xoá việc + nhãn + khách",
      pgType: "varchar",
      codeColumn: null,
      allowed: null,
      nullable: true,
    },
    proposalSql: PROPOSAL_SQL,
    proposalSqlBeforePush: PROPOSAL_SQL,
  },
];
