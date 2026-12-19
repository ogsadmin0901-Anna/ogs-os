import "server-only";

// Lõi tìm kiếm chung (OGS-181) — ô tìm trên thanh trên (src/actions/global-search.ts) và GET /api/v1/search cùng gọi.
// Tìm khách (tên, mã), deal (tên, mã DEAL, khoá OGS-…), dự án (tên, mã PRJ), việc (tên, mã TASK-#### / khoá OGS-…).
//  - Khớp chữ KHÔNG DẤU, không phân biệt hoa thường: SQL thô lấy id có public.ogs_search_norm(cột) LIKE '%…%' (hàm + chỉ mục trigram ở
//    prisma/sql/2026-12-19-ogs181-search.sql). Ký tự % _ \ trong từ khoá được escape (so đúng chữ).
//  - Quyền: dòng và số đếm của mỗi nhóm dùng ĐÚNG 1 điều kiện Prisma = quyền xem AND (id khớp chữ HOẶC đúng mã):
//      Khách: space CRM người xem là thành viên (ADMIN: mọi space CRM) AND customerViewWhere (lọc theo nhóm — OGS-174).
//      Deal / Việc: readableWorkItemWhere (thành viên space + Mức bảo mật + vai trò × Không gian — OGS-174) AND hrFinHiddenWhere
//        AND bộ lọc Riêng tư OGS-175 (chỉ người tạo thấy; CEO / Quản trị cũng không; bot luôn bị loại). Client `db` cũng tự lọc Riêng tư.
//      Dự án: readableProjectWhere (như trang dự án).
//  - SQL thô chỉ trả id ứng viên (tối đa MATCH_ID_CAP mỗi nhóm, mới nhất trước) — nội dung + số đếm luôn đọc lại qua `db`.
// Luật thuần: global-search-model.ts (chuẩn hoá từ khoá, escape, xếp hạng) + search-core-model.ts (type, ghép điều kiện, JSON API).

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { listReadableSpaceIds, readableWorkItemWhere } from "@/lib/authz";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { hrFinHiddenWhere } from "@/lib/hr-fin/hr-fin-access";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { privateWorkWhere } from "@/lib/private-work-model";
import { currentPrivacyViewer } from "@/lib/private-work";
import { IN_DELIVERY } from "@/lib/intake";
import { taskCode } from "@/lib/crm/customer-work-model";
import { normalizeTaskCode } from "@/lib/work-item-task-code";
import {
  canSearch,
  customerHref,
  dealHref,
  escapeLikePattern,
  isExactCodeMatch,
  normalizeSearchQuery,
  parseSearchTaskKey,
  projectHref,
  rankSearchHits,
  SEARCH_FETCH_LIMIT,
  SEARCH_GROUP_LABEL,
  SEARCH_GROUP_ORDER,
  workItemHref,
  type SearchGroup,
  type SearchGroupKey,
  type SearchHit,
} from "@/lib/search/global-search-model";
import { customerScopeWhere, exactCodeFilter, searchGroupWhere, textMatchWhere, workPermissionWhere } from "@/lib/search/search-core-model";

const DEAL_TYPE = "Deal";
/** Trần số id khớp chữ lấy từ SQL mỗi nhóm (chặn danh sách id quá dài khi từ khoá quá chung). Số đếm tính trong các id này. */
const MATCH_ID_CAP = 5000;

export interface SearchCoreOptions {
  /** Nhóm cần tìm (thứ tự không quan trọng). */
  groups: readonly SearchGroupKey[];
  /** Số dòng tối đa mỗi nhóm sau khi xếp hạng (ô tìm: 5; API: 20). Không vượt SEARCH_FETCH_LIMIT. */
  limit: number;
}

export interface SearchCoreResult {
  /** Từ khoá đã chuẩn hoá. */
  query: string;
  /** Đúng các nhóm được hỏi (kể cả nhóm 0 dòng), theo thứ tự `groups`. Từ khoá dưới 2 ký tự → mọi nhóm rỗng, total 0. */
  groups: SearchGroup[];
}

/** Nạp dòng khớp + dòng đúng mã (có thể nằm ngoài SEARCH_FETCH_LIMIT dòng đầu) + tổng, cùng 1 điều kiện quyền. */
interface GroupQuery<Row> {
  rows: () => Promise<Row[]>;
  exactRows: (() => Promise<Row[]>) | null;
  count: () => Promise<number>;
  toHit: (row: Row) => SearchHit;
}

async function runGroup<Row>(key: SearchGroupKey, q: string, limit: number, query: GroupQuery<Row>): Promise<SearchGroup> {
  const [rows, exact, total] = await Promise.all([query.rows(), query.exactRows ? query.exactRows() : [], query.count()]);
  const hits = rankSearchHits([...exact, ...rows].map(query.toHit), q, limit);
  return { key, label: SEARCH_GROUP_LABEL[key], total, hits };
}

const emptyGroup = (key: SearchGroupKey): SearchGroup => ({ key, label: SEARCH_GROUP_LABEL[key], total: 0, hits: [] });

// ---------- Khớp chữ không dấu (SQL thô → id) ----------
// Mỗi nhánh viết hẳn tên bảng / cột (không ghép chuỗi tên) — chỉ giá trị đi qua tham số. Biểu thức public.ogs_search_norm("cột") trùng
// biểu thức của chỉ mục trigram nên Postgres dùng được chỉ mục.

type IdRow = { id: string };

/** Mẫu LIKE '%…%' đã escape; SQL bỏ dấu + chữ thường ở cả hai vế bằng cùng 1 hàm. */
const likeOf = (q: string) => escapeLikePattern(q);

async function customerMatchIds(q: string, crmSpaceIds: readonly string[]): Promise<string[]> {
  if (crmSpaceIds.length === 0) return [];
  const p = likeOf(q);
  const rows = await db.$queryRaw<IdRow[]>`
    SELECT "id" FROM "crm_customer"
    WHERE "spaceId" = ANY(${[...crmSpaceIds]}::text[])
      AND (public.ogs_search_norm("name") LIKE '%' || public.ogs_search_norm(${p}) || '%' ESCAPE '\\'
        OR public.ogs_search_norm("code") LIKE '%' || public.ogs_search_norm(${p}) || '%' ESCAPE '\\')
    ORDER BY "updatedAt" DESC
    LIMIT ${MATCH_ID_CAP}`;
  return rows.map((r) => r.id);
}

/** Deal + việc cùng bảng work_item. `spaceIds` null = mọi space (ADMIN); deal: chỉ space CRM. withDealCode: so cả mã DEAL. */
async function workMatchIds(q: string, spaceIds: readonly string[] | null, withDealCode: boolean): Promise<string[]> {
  if (spaceIds && spaceIds.length === 0) return [];
  const p = likeOf(q);
  const inSpaces = spaceIds ? Prisma.sql`"spaceId" = ANY(${[...spaceIds]}::text[])` : Prisma.sql`"spaceId" IS NOT NULL`;
  const dealCode = withDealCode
    ? Prisma.sql`OR public.ogs_search_norm("dealCode") LIKE '%' || public.ogs_search_norm(${p}) || '%' ESCAPE '\\'`
    : Prisma.empty;
  const rows = await db.$queryRaw<IdRow[]>`
    SELECT "id" FROM "work_item"
    WHERE ${inSpaces}
      AND (public.ogs_search_norm("title") LIKE '%' || public.ogs_search_norm(${p}) || '%' ESCAPE '\\' ${dealCode})
    ORDER BY "updatedAt" DESC
    LIMIT ${MATCH_ID_CAP}`;
  return rows.map((r) => r.id);
}

async function projectMatchIds(q: string): Promise<string[]> {
  const p = likeOf(q);
  const rows = await db.$queryRaw<IdRow[]>`
    SELECT "id" FROM "space_project"
    WHERE public.ogs_search_norm("name") LIKE '%' || public.ogs_search_norm(${p}) || '%' ESCAPE '\\'
    ORDER BY "updatedAt" DESC
    LIMIT ${MATCH_ID_CAP}`;
  return rows.map((r) => r.id);
}

// ---------- Lõi ----------

/**
 * Tìm khách / deal / dự án / việc người gọi xem được. Từ khoá: bỏ khoảng trắng thừa, cắt 100 ký tự; dưới 2 ký tự → mọi nhóm rỗng.
 * Mỗi nhóm: tối đa `limit` dòng (đúng mã đứng đầu, rồi tên trùng hẳn, tên bắt đầu bằng từ khoá — so không dấu) + tổng đã lọc quyền.
 */
export async function searchCore(session: AuthSession, rawQuery: unknown, opts: SearchCoreOptions): Promise<SearchCoreResult> {
  const q = normalizeSearchQuery(rawQuery);
  const wanted = SEARCH_GROUP_ORDER.filter((k) => opts.groups.includes(k));
  if (!canSearch(q)) return { query: q, groups: wanted.map(emptyGroup) };
  const limit = Math.max(1, Math.min(opts.limit, SEARCH_FETCH_LIMIT));
  const want = (k: SearchGroupKey) => wanted.includes(k);

  // Đúng mã: từ khoá có % _ \ thì so `=` (Prisma dịch insensitive thành ILIKE không escape — spec mục 9).
  const equals = exactCodeFilter(q);
  const key = parseSearchTaskKey(q);
  const keyMatch: Prisma.WorkItemWhereInput | null = key ? { space: { key: exactCodeFilter(key.key) }, taskNumber: key.number } : null;

  // Space người gọi xem được (thành viên; ADMIN: mọi space) → space CRM của khách / deal.
  const readable = await listReadableSpaceIds(session);
  const crmSpaceIds =
    want("customer") || want("deal")
      ? (await db.space.findMany({ where: { type: "CRM", ...(readable === "ALL" ? {} : { id: { in: readable } }) }, select: { id: true } })).map((s) => s.id)
      : [];
  const work = workPermissionWhere({
    readable: readableWorkItemWhere(session),
    hrFin: hrFinHiddenWhere(session),
    privacy: privateWorkWhere(await currentPrivacyViewer()),
  });

  const runners: Record<SearchGroupKey, () => Promise<SearchGroup>> = {
    // ---------- Khách ----------
    customer: async () => {
      const scope = customerScopeWhere(crmSpaceIds, customerViewWhere(session.user.workScope));
      const ids = await customerMatchIds(q, crmSpaceIds);
      const where: Prisma.CrmCustomerWhereInput = searchGroupWhere<Prisma.CrmCustomerWhereInput>(scope, textMatchWhere<Prisma.CrmCustomerWhereInput>(ids));
      const select = { id: true, name: true, code: true, spaceId: true, space: { select: { name: true } } } satisfies Prisma.CrmCustomerSelect;
      type Row = Prisma.CrmCustomerGetPayload<{ select: typeof select }>;
      const none = crmSpaceIds.length === 0;
      return runGroup<Row>("customer", q, limit, {
        rows: () => (none || ids.length === 0 ? Promise.resolve([]) : db.crmCustomer.findMany({ where, select, orderBy: { name: "asc" }, take: SEARCH_FETCH_LIMIT })),
        exactRows: none ? null : () => db.crmCustomer.findMany({ where: searchGroupWhere<Prisma.CrmCustomerWhereInput>(scope, { code: equals }), select, take: limit }),
        count: () => (none || ids.length === 0 ? Promise.resolve(0) : db.crmCustomer.count({ where })),
        toHit: (c) => ({
          id: c.id,
          title: c.name,
          code: c.code,
          oldCode: null,
          meta: c.space.name,
          href: customerHref(c.spaceId, c.id),
          exact: isExactCodeMatch(q, [c.code]),
        }),
      });
    },

    // ---------- Deal (việc loại Deal ở space CRM) ----------
    deal: async () => {
      const scope: Prisma.WorkItemWhereInput = { AND: [work, { spaceId: { in: crmSpaceIds } }, { workItemType: { name: DEAL_TYPE } }] };
      const ids = await workMatchIds(q, crmSpaceIds, true);
      const codes: Prisma.WorkItemWhereInput[] = [{ dealCode: equals }, ...(keyMatch ? [keyMatch] : [])];
      const where = searchGroupWhere<Prisma.WorkItemWhereInput>(scope, textMatchWhere<Prisma.WorkItemWhereInput>(ids, keyMatch ? [keyMatch] : []));
      const select = {
        id: true,
        title: true,
        dealCode: true,
        taskNumber: true,
        spaceId: true,
        customerId: true,
        customer: { select: { name: true } },
        space: { select: { key: true, name: true } },
      } satisfies Prisma.WorkItemSelect;
      type Row = Prisma.WorkItemGetPayload<{ select: typeof select }>;
      const none = crmSpaceIds.length === 0;
      return runGroup<Row>("deal", q, limit, {
        rows: () => (none ? Promise.resolve([]) : db.workItem.findMany({ where, select, orderBy: { updatedAt: "desc" }, take: SEARCH_FETCH_LIMIT })),
        exactRows: none ? null : () => db.workItem.findMany({ where: searchGroupWhere<Prisma.WorkItemWhereInput>(scope, { OR: codes }), select, take: limit }),
        count: () => (none ? Promise.resolve(0) : db.workItem.count({ where })),
        toHit: (d) => {
          const oldCode = taskCode(d.space?.key, d.taskNumber) || null;
          return {
            id: d.id,
            title: d.title,
            code: d.dealCode,
            oldCode,
            meta: [d.customer?.name, d.space?.name].filter(Boolean).join(" · ") || null,
            href: dealHref(d.spaceId ?? "", d.id, d.customerId),
            exact: isExactCodeMatch(q, [d.dealCode, oldCode]),
          };
        },
      });
    },

    // ---------- Dự án (tên không dấu hoặc đúng mã PRJ###) ----------
    project: async () => {
      const [scope, ids] = await Promise.all([readableProjectWhere(session), projectMatchIds(q)]);
      const where = searchGroupWhere<Prisma.SpaceProjectWhereInput>(scope, textMatchWhere<Prisma.SpaceProjectWhereInput>(ids, [{ projectCode: equals }]));
      const select = { id: true, name: true, projectCode: true, spaceId: true, space: { select: { name: true } } } satisfies Prisma.SpaceProjectSelect;
      type Row = Prisma.SpaceProjectGetPayload<{ select: typeof select }>;
      return runGroup<Row>("project", q, limit, {
        rows: () => db.spaceProject.findMany({ where, select, orderBy: { updatedAt: "desc" }, take: SEARCH_FETCH_LIMIT }),
        exactRows: /^prj\d+$/i.test(q)
          ? () => db.spaceProject.findMany({ where: searchGroupWhere<Prisma.SpaceProjectWhereInput>(scope, { projectCode: equals }), select, take: limit })
          : null,
        count: () => db.spaceProject.count({ where }),
        toHit: (p) => ({
          id: p.id,
          title: p.name,
          code: p.projectCode,
          oldCode: null,
          meta: p.space.name,
          href: projectHref(p.spaceId, p.id),
          exact: isExactCodeMatch(q, [p.projectCode]),
        }),
      });
    },

    // ---------- Việc (mọi việc không phải Deal, đã vào làm) ----------
    task: async () => {
      const notDeal: Prisma.WorkItemWhereInput = { OR: [{ typeId: null }, { workItemType: { name: { not: DEAL_TYPE } } }] };
      const scope: Prisma.WorkItemWhereInput = { AND: [work, IN_DELIVERY, { spaceId: { not: null } }, notDeal] };
      // Mã TASK-#### (OGS-35): "task-7" / "TASK-0007" → đúng mã; mã cũ KEY-n vẫn tìm được (keyMatch).
      const taskCodeQ = normalizeTaskCode(q);
      const exactCodes: Prisma.WorkItemWhereInput[] = [...(keyMatch ? [keyMatch] : []), ...(taskCodeQ ? [{ taskCode: taskCodeQ }] : [])];
      const ids = await workMatchIds(q, readable === "ALL" ? null : readable, false);
      const where = searchGroupWhere<Prisma.WorkItemWhereInput>(scope, textMatchWhere<Prisma.WorkItemWhereInput>(ids, exactCodes));
      const select = {
        id: true,
        title: true,
        taskNumber: true,
        taskCode: true,
        spaceId: true,
        space: { select: { key: true, name: true } },
        workItemType: { select: { name: true } },
      } satisfies Prisma.WorkItemSelect;
      type Row = Prisma.WorkItemGetPayload<{ select: typeof select }>;
      return runGroup<Row>("task", q, limit, {
        rows: () => db.workItem.findMany({ where, select, orderBy: { updatedAt: "desc" }, take: SEARCH_FETCH_LIMIT }),
        exactRows: exactCodes.length ? () => db.workItem.findMany({ where: searchGroupWhere<Prisma.WorkItemWhereInput>(scope, { OR: exactCodes }), select, take: 1 }) : null,
        count: () => db.workItem.count({ where }),
        toHit: (t) => {
          const oldCode = taskCode(t.space?.key, t.taskNumber) || null;
          return {
            id: t.id,
            title: t.title,
            code: t.taskCode,
            oldCode,
            meta: [t.workItemType?.name, t.space?.name].filter(Boolean).join(" · ") || null,
            href: workItemHref(t.spaceId ?? "", t.id),
            exact: isExactCodeMatch(q, [oldCode, t.taskCode]) || (!!taskCodeQ && taskCodeQ === t.taskCode),
          };
        },
      });
    },
  };

  const groups = await Promise.all(wanted.map((k) => runners[k]()));
  return { query: q, groups };
}
