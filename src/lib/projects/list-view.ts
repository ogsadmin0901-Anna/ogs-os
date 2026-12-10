// Danh sách dự án (tab Projects) — lọc theo Người phụ trách / Sản phẩm + chọn cách nhóm (EXC-1401). Luật THUẦN, dùng chung trang
// server (đọc URL) + giao diện. URL: ?pic=<id,...>&member=<id,...>&product=<id,...>&groupBy=product|pic|none — "none" trong pic / product = "Chưa có".
// EXC-1891: tách ô "PIC / Tham gia" thành 2 ô — ?pic= chỉ còn lọc theo PIC (link cũ vẫn mở, lọc chặt hơn), ?member= lọc theo người tham gia
// đã lưu của dự án (participantIds — không gộp PIC / người tạo).
// EXC-1891 (góp ý binh.lt 2026-11-28): bỏ nút "Của tôi" / "Tất cả" của EXC-1758 — mở trang thì ô PIC tự chọn người đang xem; bỏ chọn PIC
// = xem mọi dự án (ghi ?scope=all trên link để tải lại không tự chọn lại).
// Test: src/lib/projects/list-view.test.ts.

import type { Ymd } from "@/lib/calendar-time";
import { compareProjects } from "@/lib/projects/model";
import { projectPeopleIds } from "@/lib/projects/project-participation";
import type { UrlCodec } from "@/lib/url-state-model";

/** Giá trị lọc "Chưa có người phụ trách" / "Chưa có sản phẩm". */
export const NONE_KEY = "none";

export const PROJECT_GROUP_BYS = ["product", "pic", "none"] as const;
export type ProjectGroupBy = (typeof PROJECT_GROUP_BYS)[number];
/** Không có / sai groupBy → nhóm theo Sản phẩm (như trước). */
export const DEFAULT_GROUP_BY: ProjectGroupBy = "product";

export const GROUP_BY_LABEL: Readonly<Record<ProjectGroupBy, string>> = {
  product: "Sản phẩm",
  pic: "Người phụ trách",
  none: "Không nhóm",
};

export interface ProjectListQuery {
  /** Người phụ trách (PIC) — "none" = chưa có PIC. Mặc định = người đang xem (EXC-1891 góp ý binh.lt); rỗng = mọi dự án. */
  pic: string[];
  /** Người tham gia (EXC-1891) — không tính PIC là người tham gia, không có "Chưa có". */
  member: string[];
  product: string[];
  groupBy: ProjectGroupBy;
}

type RawParam = string | readonly string[] | null | undefined;

const firstOf = (raw: RawParam): string => (Array.isArray(raw) ? (raw[0] ?? "") : ((raw as string | null | undefined) ?? ""));

export function parseGroupBy(raw: RawParam): ProjectGroupBy {
  const value = firstOf(raw).trim();
  return (PROJECT_GROUP_BYS as readonly string[]).includes(value) ? (value as ProjectGroupBy) : DEFAULT_GROUP_BY;
}

/** "a,b,none" → id có trong `allowed` (hoặc NONE_KEY), bỏ trùng, giữ thứ tự. Id lạ / rỗng bỏ qua, không báo lỗi. */
export function parseIdList(raw: RawParam, allowed: ReadonlySet<string>): string[] {
  const parts = (Array.isArray(raw) ? raw : [firstOf(raw)]).flatMap((s: string) => s.split(","));
  const out: string[] = [];
  for (const part of parts) {
    const id = part.trim();
    if (!id || out.includes(id)) continue;
    if (id === NONE_KEY || allowed.has(id)) out.push(id);
  }
  return out;
}

const hasRaw = (raw: RawParam): boolean => (Array.isArray(raw) ? raw.join(",") : firstOf(raw)).trim() !== "";

/**
 * Ô PIC tự chọn sẵn người đang xem khi link không nói gì về người: không có ?pic=, ?member= và không có ?scope=all (đánh dấu "đã bỏ
 * chọn PIC" — giữ được cả link "Tất cả" cũ của EXC-1758). Có ?member= mà không có ?pic= = người gửi link chỉ lọc Tham gia → không tự chọn PIC.
 */
export function usesDefaultPic(params: { scope?: RawParam; pic?: RawParam; member?: RawParam }): boolean {
  return firstOf(params.scope).trim() !== "all" && !hasRaw(params.pic) && !hasRaw(params.member);
}

/**
 * Người được chọn sẵn ở ô PIC khi link không nói gì (OGS-100): CEO / Admin hệ thống → "" (mặc định Tất cả); người khác → chính mình
 * ("Của tôi"). Admin của space KHÔNG được mặc định Tất cả.
 */
export function defaultPicId(currentUserId: string, allByDefault: boolean): string {
  return allByDefault ? "" : currentUserId;
}

/**
 * `defaultPic` = người chọn sẵn ở ô PIC (defaultPicId); "" = mặc định Tất cả (CEO / Admin hệ thống — OGS-100).
 */
export function parseProjectListQuery(
  params: { scope?: RawParam; pic?: RawParam; member?: RawParam; product?: RawParam; groupBy?: RawParam },
  allowed: { picIds: ReadonlySet<string>; memberIds: ReadonlySet<string>; productIds: ReadonlySet<string> },
  defaultPic: string,
): ProjectListQuery {
  return {
    // binh.lt 2026-11-28: bỏ nút "Của tôi" / "Tất cả" — mặc định ô PIC = chính mình; muốn xem tất cả thì bỏ chọn.
    pic: usesDefaultPic(params) ? (defaultPic ? [defaultPic] : []) : parseIdList(params.pic, allowed.picIds),
    // Ô Tham gia không có mục "Chưa có" (spec EXC-1891 G2) → bỏ "none".
    member: parseIdList(params.member, allowed.memberIds).filter((id) => id !== NONE_KEY),
    product: parseIdList(params.product, allowed.productIds),
    groupBy: parseGroupBy(params.groupBy),
  };
}

/** Ô PIC đang ở mặc định: chỉ chọn chính người xem. */
export const isDefaultPic = (pic: readonly string[], currentUserId: string): boolean =>
  pic.length === 1 && pic[0] === currentUserId;

export const hasProjectFilter = (q: Pick<ProjectListQuery, "pic" | "member" | "product">): boolean =>
  q.pic.length > 0 || q.member.length > 0 || q.product.length > 0;

/**
 * Chuỗi query cho URL (không có "?"); bỏ phần mặc định (ô PIC = người xem, không lọc khác, nhóm theo Sản phẩm). Bỏ chọn hết PIC và Tham gia
 * → ghi ?scope=all để tải lại / gửi link không tự chọn lại PIC.
 */
export function projectListSearch(q: ProjectListQuery, defaultPic: string): string {
  const params = new URLSearchParams();
  const picOmitted = q.member.length === 0 && isDefaultPic(q.pic, defaultPic);
  // Mặc định đã là Tất cả (CEO / Admin hệ thống) → không cần ?scope=all.
  if (q.pic.length === 0 && q.member.length === 0 && defaultPic) params.set("scope", "all");
  if (q.pic.length > 0 && !picOmitted) params.set("pic", q.pic.join(","));
  if (q.member.length > 0) params.set("member", q.member.join(","));
  if (q.product.length > 0) params.set("product", q.product.join(","));
  if (q.groupBy !== DEFAULT_GROUP_BY) params.set("groupBy", q.groupBy);
  // URLSearchParams mã hoá "," thành %2C — id cuid không có ký tự lạ nên để dấu phẩy cho link dễ đọc.
  return params.toString().replace(/%2C/g, ",");
}

/**
 * Id người của 1 dòng ở danh sách dự án. memberIds: PIC + người tạo + người tham gia đã lưu (như trang chi tiết — EXC-1788).
 * participantIds (ô Tham gia): CHỈ danh sách người tham gia đã lưu — không tự thêm PIC / người tạo (EXC-1891 G4). THUẦN.
 */
export function projectListPeople(row: {
  ownerId: string | null;
  createdById: string | null;
  storedMemberIds: readonly string[];
}): { memberIds: string[]; participantIds: string[] } {
  return {
    memberIds: projectPeopleIds({ ownerId: row.ownerId, createdById: row.createdById, memberIds: row.storedMemberIds }),
    participantIds: [...new Set(row.storedMemberIds)],
  };
}

interface FilterableProject {
  owner: { id: string } | null;
  product: { id: string } | null;
  /** Người tham gia đã lưu (EXC-1891) — ô Tham gia. Vắng = không có người tham gia. */
  participantIds?: readonly string[];
}

const matches = (selected: readonly string[], id: string | null): boolean =>
  selected.length === 0 || selected.includes(id ?? NONE_KEY);

/** Ô Tham gia: 1 trong các người đã chọn có trong danh sách người tham gia đã lưu. PIC không tự tính là người tham gia (EXC-1891 G4). */
const matchesMember = (selected: readonly string[], p: FilterableProject): boolean =>
  selected.length === 0 || (p.participantIds ?? []).some((id) => selected.includes(id));

/**
 * Lọc PIC VÀ Tham gia VÀ Sản phẩm (mỗi bộ lọc: khớp 1 trong các giá trị đã chọn). EXC-1891: PIC chỉ xét người phụ trách ("none" = chưa có
 * PIC), không còn gộp người tham gia như trước (owner 2026-11-27). Giữ thứ tự gốc.
 */
export function filterProjects<T extends FilterableProject>(
  projects: readonly T[],
  q: Pick<ProjectListQuery, "pic" | "member" | "product">,
): T[] {
  return projects.filter((p) => matches(q.pic, p.owner?.id ?? null) && matchesMember(q.member, p) && matches(q.product, p.product?.id ?? null));
}

export interface ProjectOwnerGroup<T> {
  /** null = "Chưa có người phụ trách" (luôn cuối). */
  owner: { id: string; name: string; avatarUrl: string | null } | null;
  items: T[];
}

/**
 * Nhóm theo Người phụ trách: mỗi PIC 1 nhóm (kể cả PIC đã rời space), tên A→Z; dự án chưa có PIC vào nhóm cuối. Trong nhóm theo
 * compareProjects (như nhóm Sản phẩm). Không sửa mảng gốc.
 */
export function groupProjectsByOwner<
  T extends { name: string; startDate: Ymd | null; endDate: Ymd | null; owner: { id: string; name: string; avatarUrl: string | null } | null },
>(projects: readonly T[], today: Ymd): ProjectOwnerGroup<T>[] {
  const byKey = new Map<string, ProjectOwnerGroup<T>>();
  for (const project of projects) {
    const key = project.owner?.id ?? "";
    const group = byKey.get(key) ?? { owner: project.owner, items: [] };
    byKey.set(key, { ...group, items: [...group.items, project] });
  }
  return [...byKey.values()]
    .map((g) => ({ ...g, items: [...g.items].sort((a, b) => compareProjects(a, b, today)) }))
    .sort((a, b) => (a.owner === null ? 1 : b.owner === null ? -1 : a.owner.name.localeCompare(b.owner.name, "vi") || a.owner.id.localeCompare(b.owner.id)));
}

/** Tham số URL của danh sách dự án (OGS-63 — useUrlState). */
export const PROJECT_LIST_KEYS = ["scope", "pic", "member", "product", "groupBy"] as const;

/**
 * Codec URL ⇄ bộ lọc danh sách dự án cho useUrlState (src/hooks/use-url-state.ts): đọc thẳng URL đang có (Back / Forward không dùng
 * bộ lọc cũ của RSC trong cache), ghi bằng projectListSearch (bỏ phần mặc định).
 */
export function projectListCodec(
  allowed: { picIds: ReadonlySet<string>; memberIds: ReadonlySet<string>; productIds: ReadonlySet<string> },
  defaultPic: string,
): UrlCodec<ProjectListQuery> {
  return {
    keys: PROJECT_LIST_KEYS,
    parse: (p) =>
      parseProjectListQuery(
        { scope: p.getAll("scope"), pic: p.getAll("pic"), member: p.getAll("member"), product: p.getAll("product"), groupBy: p.getAll("groupBy") },
        allowed,
        defaultPic,
      ),
    write: (q) => new URLSearchParams(projectListSearch(q, defaultPic)),
  };
}

/** Số bộ lọc đang bật (PIC, Tham gia, Sản phẩm) — số trên nút "Bộ lọc" (OGS-100). Nhóm theo không tính là lọc. */
export function projectFilterCount(q: Pick<ProjectListQuery, "pic" | "member" | "product">): number {
  return [q.pic, q.member, q.product].filter((ids) => ids.length > 0).length;
}

/**
 * "Của tôi" mặc định mà rỗng (OGS-100): ô PIC đang ở mặc định (chỉ mình), không lọc khác, không dự án nào → hiện tất cả dự án kèm dòng
 * nhắc thay vì trang trống. Trả bộ lọc dùng để hiện + cờ đang tự mở rộng.
 */
export function effectiveProjectQuery<T extends FilterableProject>(
  projects: readonly T[],
  q: ProjectListQuery,
  defaultPic: string,
): { query: ProjectListQuery; widened: boolean } {
  const atDefault = !!defaultPic && isDefaultPic(q.pic, defaultPic) && q.member.length === 0 && q.product.length === 0;
  if (atDefault && projects.length > 0 && filterProjects(projects, q).length === 0) return { query: { ...q, pic: [] }, widened: true };
  return { query: q, widened: false };
}

/** Nhãn ngắn của danh sách dự án đã lọc cho breadcrumb (chỉ đọc URL): "Tất cả" / "Đã lọc"; null = mặc định (dự án của tôi). */
export function projectListFilterLabel(params: URLSearchParams): string | null {
  const has = (key: string) => (params.get(key) ?? "").trim() !== "";
  if (has("pic") || has("member") || has("product")) return "Đã lọc";
  if ((params.get("scope") ?? "").trim() === "all") return "Tất cả";
  return null;
}
