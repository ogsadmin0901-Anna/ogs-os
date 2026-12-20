// Luật THUẦN của lõi tìm kiếm chung (OGS-181): kiểm `type` của API, ghép điều kiện quyền cho từng nhóm, đổi kết quả sang JSON
// snake_case của GET /api/v1/search. Lõi chạy DB ở src/lib/search/search-core.ts (ô tìm trên thanh trên + API cùng gọi).
// Không import db / server-only để test chạy bằng tsx.

import type { Prisma } from "@prisma/client";
import { SEARCH_GROUP_ORDER, type SearchGroup, type SearchGroupKey, type SearchHit } from "@/lib/search/global-search-model";

// ---------- Tham số `type` của API ----------

export const SEARCH_API_TYPES = ["all", "client", "deal", "project", "task"] as const;
export type SearchApiType = (typeof SEARCH_API_TYPES)[number];

export const SEARCH_API_MSG = {
  badType: "Tham số type không hợp lệ — dùng all, client, deal, project hoặc task",
} as const;

const GROUP_OF_TYPE: Record<Exclude<SearchApiType, "all">, SearchGroupKey> = {
  client: "customer",
  deal: "deal",
  project: "project",
  task: "task",
};

/** `type` (thiếu / rỗng = all) → các nhóm cần tìm; giá trị lạ → null (route trả 422). Không phân biệt hoa thường, bỏ khoảng trắng. */
export function parseSearchType(raw: string | null | undefined): { type: SearchApiType; groups: SearchGroupKey[] } | null {
  const value = (raw ?? "").trim().toLowerCase() || "all";
  if (!(SEARCH_API_TYPES as readonly string[]).includes(value)) return null;
  const type = value as SearchApiType;
  return { type, groups: type === "all" ? [...SEARCH_GROUP_ORDER] : [GROUP_OF_TYPE[type]] };
}

// ---------- Ghép điều kiện quyền ----------
// Mỗi nhóm: dòng và số đếm dùng CÙNG 1 điều kiện = quyền xem (AND) khớp chữ. Khớp chữ = id lấy từ SQL bỏ dấu (search-core.ts) HOẶC
// đúng mã (mã cũ KEY-n / TASK-#### / mã khách / DEAL / PRJ). Luôn bọc `{ AND: [...] }` để spread của người gọi không ghi đè.

/**
 * Điều kiện Prisma "đúng mã" (mã khách / DEAL / PRJ / khoá space). Prisma dịch `equals` + `mode: "insensitive"` thành ILIKE và KHÔNG
 * escape % _ \ → từ khoá "%%" / "CUS00_" sẽ thành ký tự đại diện (spec mục 9). Từ khoá có % _ \ → so đúng từng ký tự (`=`, phân biệt
 * hoa thường); còn lại → không phân biệt hoa thường như cũ.
 */
export function exactCodeFilter(value: string): { equals: string; mode?: "insensitive" } {
  return /[\\%_]/.test(value) ? { equals: value } : { equals: value, mode: "insensitive" };
}

/** Khớp chữ: id từ SQL bỏ dấu, hoặc 1 trong các điều kiện đúng mã. */
export function textMatchWhere<W extends object>(matchIds: readonly string[], codeMatches: readonly W[] = []): { OR: (W | { id: { in: string[] } })[] } {
  return { OR: [{ id: { in: [...matchIds] } }, ...codeMatches] };
}

/** Khách: space CRM người xem là thành viên (ADMIN: mọi space CRM) AND lọc theo nhóm (customerViewWhere — OGS-174). */
export function customerScopeWhere(crmSpaceIds: readonly string[], viewWhere: Prisma.CrmCustomerWhereInput): Prisma.CrmCustomerWhereInput {
  return { AND: [{ spaceId: { in: [...crmSpaceIds] } }, viewWhere] };
}

export interface WorkSearchPermission {
  /** readableWorkItemWhere (thành viên space + Mức bảo mật + bảng quyền V6.3 theo vai trò × Không gian — OGS-174). */
  readable: Prisma.WorkItemWhereInput;
  /** hrFinHiddenWhere (OGS-148). */
  hrFin: Prisma.WorkItemWhereInput;
  /** Bộ lọc Riêng tư (OGS-175, privateWorkWhere theo người xem): chỉ người tạo thấy, CEO / Quản trị cũng không; bot luôn bị loại. */
  privacy: Prisma.WorkItemWhereInput;
}

/** Quyền xem 1 việc (deal / task) khi tìm: đủ cả 3 lớp. */
export function workPermissionWhere(p: WorkSearchPermission): Prisma.WorkItemWhereInput {
  return { AND: [p.readable, p.hrFin, p.privacy] };
}

/** Điều kiện cuối của 1 nhóm = phạm vi (quyền + loại) AND khớp chữ. Dùng cho cả findMany lẫn count. */
export function searchGroupWhere<W extends object>(scope: W, match: W): { AND: W[] } {
  return { AND: [scope, match] };
}

// ---------- JSON của API ----------

export interface SearchApiItem {
  id: string;
  /** Tên khách / dự án, tiêu đề deal / việc. */
  title: string;
  /** Mã chính: mã khách, DEAL…, PRJ…, TASK-####. */
  code: string | null;
  /** Mã cũ theo space (OGS-…) của deal / việc. */
  old_code: string | null;
  /** Dòng phụ: space, khách của deal, loại việc. */
  subtitle: string | null;
  /** Đường dẫn mở trong Ogs OS. */
  link: string;
}

export interface SearchApiGroup {
  total: number;
  items: SearchApiItem[];
}

export type SearchApiResponse = Partial<Record<"clients" | "deals" | "projects" | "tasks", SearchApiGroup>>;

const API_KEY: Record<SearchGroupKey, keyof SearchApiResponse> = {
  customer: "clients",
  deal: "deals",
  project: "projects",
  task: "tasks",
};

function apiItem(hit: SearchHit): SearchApiItem {
  return { id: hit.id, title: hit.title, code: hit.code, old_code: hit.oldCode, subtitle: hit.meta, link: hit.href };
}

/** Kết quả lõi → JSON API: chỉ các nhóm được hỏi (type khác all → 1 nhóm), nhóm không có dòng vẫn trả `{ total: 0, items: [] }`. */
export function toSearchApiResponse(requested: readonly SearchGroupKey[], groups: readonly SearchGroup[]): SearchApiResponse {
  const out: SearchApiResponse = {};
  for (const key of requested) {
    const g = groups.find((x) => x.key === key);
    out[API_KEY[key]] = { total: g?.total ?? 0, items: (g?.hits ?? []).map(apiItem) };
  }
  return out;
}
