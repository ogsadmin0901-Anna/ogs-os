// Danh sách dự án (tab Projects) — lọc theo Người phụ trách / Khách hàng / Dịch vụ + chọn cách nhóm (EXC-1401). Luật THUẦN, dùng chung trang
// server (đọc URL) + giao diện. URL: ?pic=<id,...>&member=<id,...>&customer=<id,...>&service=<id,...>&groupBy=customer|service|pic|none — "none" = "Chưa có / Chưa gắn".
// EXC-1891: tách ô "PIC / Tham gia" thành 2 ô — ?pic= chỉ còn lọc theo PIC (link cũ vẫn mở, lọc chặt hơn), ?member= lọc theo người tham gia
// đã lưu của dự án (participantIds — không gộp PIC / người tạo).
// EXC-1891 (góp ý binh.lt 2026-11-28): bỏ nút "Của tôi" / "Tất cả" của EXC-1758 — mở trang thì ô PIC tự chọn người đang xem; bỏ chọn PIC
// = xem mọi dự án (ghi ?scope=all trên link để tải lại không tự chọn lại).
// OGS-116: bỏ lọc / nhóm "Sản phẩm" khỏi giao diện (dữ liệu sản phẩm giữ nguyên) — thay bằng Khách hàng (khách chính) + Dịch vụ,
// mặc định nhóm theo Khách hàng. Link cũ: ?groupBy=product → nhóm theo Khách hàng; ?product= bỏ qua (ghi lại URL thì tự xoá).
// Test: src/lib/projects/list-view.test.ts.

import type { Ymd } from "@/lib/calendar-time";
import { compareProjects } from "@/lib/projects/model";
import { projectPeopleIds } from "@/lib/projects/project-participation";
import type { UrlCodec } from "@/lib/url-state-model";

/** Giá trị lọc "Chưa có người phụ trách" / "Chưa gắn khách hàng" / "Chưa gắn dịch vụ". */
export const NONE_KEY = "none";
/** Ô Khách hàng: dự án nội bộ (không gắn khách — isInternal). */
export const INTERNAL_KEY = "internal";

export const PROJECT_GROUP_BYS = ["customer", "service", "pic", "none"] as const;
export type ProjectGroupBy = (typeof PROJECT_GROUP_BYS)[number];
/** Không có / sai groupBy (kể cả link cũ ?groupBy=product) → nhóm theo Khách hàng (OGS-116). */
export const DEFAULT_GROUP_BY: ProjectGroupBy = "customer";

export interface ProjectListQuery {
  /** Người phụ trách (PIC) — "none" = chưa có PIC. Mặc định = người đang xem (EXC-1891 góp ý binh.lt); rỗng = mọi dự án. */
  pic: string[];
  /** Người tham gia (EXC-1891) — không tính PIC là người tham gia, không có "Chưa có". */
  member: string[];
  /** Khách chính của dự án — "none" = chưa gắn khách, "internal" = dự án nội bộ. */
  customer: string[];
  /** Dịch vụ của dự án — "none" = chưa gắn dịch vụ. */
  service: string[];
  groupBy: ProjectGroupBy;
}

/** Id được phép trên URL của từng ô lọc (id lạ bỏ qua). */
export interface ProjectListAllowed {
  picIds: ReadonlySet<string>;
  memberIds: ReadonlySet<string>;
  customerIds: ReadonlySet<string>;
  serviceIds: ReadonlySet<string>;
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
  params: { scope?: RawParam; pic?: RawParam; member?: RawParam; customer?: RawParam; service?: RawParam; groupBy?: RawParam },
  allowed: ProjectListAllowed,
  defaultPic: string,
): ProjectListQuery {
  return {
    // binh.lt 2026-11-28: bỏ nút "Của tôi" / "Tất cả" — mặc định ô PIC = chính mình; muốn xem tất cả thì bỏ chọn.
    pic: usesDefaultPic(params) ? (defaultPic ? [defaultPic] : []) : parseIdList(params.pic, allowed.picIds),
    // Ô Tham gia không có mục "Chưa có" (spec EXC-1891 G2) → bỏ "none".
    member: parseIdList(params.member, allowed.memberIds).filter((id) => id !== NONE_KEY),
    customer: parseIdList(params.customer, allowed.customerIds),
    service: parseIdList(params.service, allowed.serviceIds),
    groupBy: parseGroupBy(params.groupBy),
  };
}

/** Ô PIC đang ở mặc định: chỉ chọn chính người xem. */
export const isDefaultPic = (pic: readonly string[], currentUserId: string): boolean =>
  pic.length === 1 && pic[0] === currentUserId;

type FilterPart = Pick<ProjectListQuery, "pic" | "member" | "customer" | "service">;

export const hasProjectFilter = (q: FilterPart): boolean => projectFilterCount(q) > 0;

/**
 * Chuỗi query cho URL (không có "?"); bỏ phần mặc định (ô PIC = người xem, không lọc khác, nhóm theo Khách hàng). Bỏ chọn hết PIC và Tham gia
 * → ghi ?scope=all để tải lại / gửi link không tự chọn lại PIC.
 */
export function projectListSearch(q: ProjectListQuery, defaultPic: string): string {
  const params = new URLSearchParams();
  const picOmitted = q.member.length === 0 && isDefaultPic(q.pic, defaultPic);
  // Mặc định đã là Tất cả (CEO / Admin hệ thống) → không cần ?scope=all.
  if (q.pic.length === 0 && q.member.length === 0 && defaultPic) params.set("scope", "all");
  if (q.pic.length > 0 && !picOmitted) params.set("pic", q.pic.join(","));
  if (q.member.length > 0) params.set("member", q.member.join(","));
  if (q.customer.length > 0) params.set("customer", q.customer.join(","));
  if (q.service.length > 0) params.set("service", q.service.join(","));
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
  /** Khách chính; null = chưa gắn khách (hoặc nội bộ — isInternal). */
  customer: { id: string } | null;
  isInternal?: boolean;
  /** Dịch vụ của dự án; null / vắng = chưa gắn dịch vụ. */
  service?: { id: string } | null;
  /** Người tham gia đã lưu (EXC-1891) — ô Tham gia. Vắng = không có người tham gia. */
  participantIds?: readonly string[];
}

const matches = (selected: readonly string[], id: string | null): boolean =>
  selected.length === 0 || selected.includes(id ?? NONE_KEY);

/** Khoá Khách hàng của 1 dự án: id khách chính; nội bộ → "internal"; chưa gắn → "none". */
export const projectCustomerKey = (p: { customer: { id: string } | null; isInternal?: boolean }): string =>
  p.customer?.id ?? (p.isInternal ? INTERNAL_KEY : NONE_KEY);

/** Ô Tham gia: 1 trong các người đã chọn có trong danh sách người tham gia đã lưu. PIC không tự tính là người tham gia (EXC-1891 G4). */
const matchesMember = (selected: readonly string[], p: FilterableProject): boolean =>
  selected.length === 0 || (p.participantIds ?? []).some((id) => selected.includes(id));

/**
 * Lọc PIC VÀ Tham gia VÀ Khách hàng VÀ Dịch vụ (mỗi bộ lọc: khớp 1 trong các giá trị đã chọn). EXC-1891: PIC chỉ xét người phụ trách
 * ("none" = chưa có PIC), không còn gộp người tham gia như trước (owner 2026-11-27). Giữ thứ tự gốc.
 */
export function filterProjects<T extends FilterableProject>(projects: readonly T[], q: FilterPart): T[] {
  return projects.filter(
    (p) =>
      matches(q.pic, p.owner?.id ?? null) &&
      matchesMember(q.member, p) &&
      (q.customer.length === 0 || q.customer.includes(projectCustomerKey(p))) &&
      matches(q.service, p.service?.id ?? null),
  );
}

export interface ProjectOwnerGroup<T> {
  /** null = "Chưa có người phụ trách" (luôn cuối). */
  owner: { id: string; name: string; avatarUrl: string | null } | null;
  items: T[];
}

/**
 * Nhóm theo Người phụ trách: mỗi PIC 1 nhóm (kể cả PIC đã rời space), tên A→Z; dự án chưa có PIC vào nhóm cuối. Trong nhóm theo
 * compareProjects. Không sửa mảng gốc.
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

export interface ProjectRefGroup<T> {
  /** Id nhóm: id khách / dịch vụ, "internal" (nội bộ) hoặc "none" (chưa gắn — luôn cuối). */
  key: string;
  /** null = nhóm "Nội bộ" / "Chưa gắn…" (giao diện tự đặt tên theo key). */
  ref: { id: string; name: string } | null;
  items: T[];
}

/** Thứ tự nhóm: tên A→Z, rồi "Nội bộ", "Chưa gắn…" cuối. */
const groupRank = (g: { key: string }): number => (g.key === NONE_KEY ? 2 : g.key === INTERNAL_KEY ? 1 : 0);

function groupByRef<T extends SortableRow>(
  projects: readonly T[],
  today: Ymd,
  refOf: (p: T) => { key: string; ref: { id: string; name: string } | null },
): ProjectRefGroup<T>[] {
  const byKey = new Map<string, ProjectRefGroup<T>>();
  for (const project of projects) {
    const { key, ref } = refOf(project);
    const group = byKey.get(key) ?? { key, ref, items: [] };
    byKey.set(key, { ...group, items: [...group.items, project] });
  }
  return [...byKey.values()]
    .map((g) => ({ ...g, items: [...g.items].sort((a, b) => compareProjects(a, b, today)) }))
    .sort((a, b) => groupRank(a) - groupRank(b) || (a.ref && b.ref ? a.ref.name.localeCompare(b.ref.name, "vi") || a.key.localeCompare(b.key) : 0));
}

type SortableRow = { name: string; startDate: Ymd | null; endDate: Ymd | null };

/**
 * Nhóm theo Khách hàng (OGS-116, mặc định): mỗi khách chính 1 nhóm, tên A→Z; dự án nội bộ vào nhóm "Nội bộ"; chưa gắn khách vào nhóm
 * cuối. Trong nhóm theo compareProjects. Không sửa mảng gốc.
 */
export function groupProjectsByCustomer<T extends SortableRow & { customer: { id: string; name: string } | null; isInternal?: boolean }>(
  projects: readonly T[],
  today: Ymd,
): ProjectRefGroup<T>[] {
  return groupByRef(projects, today, (p) => ({ key: projectCustomerKey(p), ref: p.customer ? { id: p.customer.id, name: p.customer.name } : null }));
}

/** Nhóm theo Dịch vụ (OGS-116): tên A→Z, "Chưa gắn dịch vụ" cuối. */
export function groupProjectsByService<T extends SortableRow & { service?: { id: string; name: string } | null }>(
  projects: readonly T[],
  today: Ymd,
): ProjectRefGroup<T>[] {
  return groupByRef(projects, today, (p) => ({ key: p.service?.id ?? NONE_KEY, ref: p.service ?? null }));
}

/** Tham số URL của danh sách dự án (OGS-63 — useUrlState). "product" giữ trong danh sách để ghi lại URL thì xoá ?product= cũ (OGS-116). */
export const PROJECT_LIST_KEYS = ["scope", "pic", "member", "customer", "service", "product", "groupBy"] as const;

/**
 * Codec URL ⇄ bộ lọc danh sách dự án cho useUrlState (src/hooks/use-url-state.ts): đọc thẳng URL đang có (Back / Forward không dùng
 * bộ lọc cũ của RSC trong cache), ghi bằng projectListSearch (bỏ phần mặc định).
 */
export function projectListCodec(allowed: ProjectListAllowed, defaultPic: string): UrlCodec<ProjectListQuery> {
  return {
    keys: PROJECT_LIST_KEYS,
    parse: (p) =>
      parseProjectListQuery(
        {
          scope: p.getAll("scope"),
          pic: p.getAll("pic"),
          member: p.getAll("member"),
          customer: p.getAll("customer"),
          service: p.getAll("service"),
          groupBy: p.getAll("groupBy"),
        },
        allowed,
        defaultPic,
      ),
    write: (q) => new URLSearchParams(projectListSearch(q, defaultPic)),
  };
}

/** Số bộ lọc đang bật (PIC, Tham gia, Khách hàng, Dịch vụ) — số trên nút "Bộ lọc" (OGS-100). Nhóm theo không tính là lọc. */
export function projectFilterCount(q: FilterPart): number {
  return [q.pic, q.member, q.customer, q.service].filter((ids) => ids.length > 0).length;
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
  const atDefault = !!defaultPic && isDefaultPic(q.pic, defaultPic) && q.member.length === 0 && q.customer.length === 0 && q.service.length === 0;
  if (atDefault && projects.length > 0 && filterProjects(projects, q).length === 0) return { query: { ...q, pic: [] }, widened: true };
  return { query: q, widened: false };
}

/** Nhãn ngắn của danh sách dự án đã lọc cho breadcrumb (chỉ đọc URL): "Tất cả" / "Đã lọc"; null = mặc định (dự án của tôi). */
export function projectListFilterLabel(params: URLSearchParams): string | null {
  const has = (key: string) => (params.get(key) ?? "").trim() !== "";
  if (has("pic") || has("member") || has("customer") || has("service")) return "Đã lọc";
  if ((params.get("scope") ?? "").trim() === "all") return "Tất cả";
  return null;
}
