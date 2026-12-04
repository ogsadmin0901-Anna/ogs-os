// Stage khách hàng (outreach) + Kanban khách hàng — EXC-1953, EXC-2048. THUẦN (dùng cả server, client, test): bộ stage
// mặc định, khách chưa có stage → stage đầu, lọc (sale / nguồn / tỉnh / nhóm khách — EXC-2176), đếm cột, lọc sale mặc định, bình luận mới nhất trên thẻ, sắp lại thứ tự,
// số khách trên từng lựa chọn của ô lọc (EXC-2193).
// Test: customer-stage-model.test.ts.

import { vnYmd } from "@/lib/calendar-time";
import { sameIdSet } from "@/lib/crm/customer-group-model";

/** Space chưa có stage nào → tạo bộ này (spec mục 6), theo đúng thứ tự. */
export const DEFAULT_CUSTOMER_STAGES = ["Chưa tiếp cận", "Đã liên hệ", "Quan tâm", "Đang có deal", "Đã mua", "Chăm sóc", "Ngừng"] as const;

/** Mỗi cột hiện trước bấy nhiêu thẻ; số đếm trên cột vẫn là tổng đúng (PO chốt hiệu năng). */
export const KANBAN_COLUMN_LIMIT = 100;
/** Giá trị bộ lọc "chưa có" (chưa có sale phụ trách / nguồn / tỉnh). */
export const FILTER_NONE = "none";
/** Giá trị "Tất cả" của ô Sale phụ trách trên đường dẫn — phân biệt với đường dẫn chưa có lọc (EXC-2048 G2). */
export const FILTER_ALL = "all";
/** Độ dài tối đa đoạn bình luận gửi xuống thẻ (thẻ chỉ hiện 2 dòng). */
export const COMMENT_PREVIEW_MAX = 240;

export const CUSTOMER_STAGE_FIELD = "customerStage";
export const CUSTOMER_STAGE_EDIT_DENIED = "Bạn chưa được quyền sửa khách này — nhờ Quản lý space đổi giúp";
export const KEEP_ONE_STAGE = "Cần giữ ít nhất 1 stage.";
export const EMPTY_KANBAN = "Chưa có khách hàng nào khớp bộ lọc.";

export interface StageRef {
  id: string;
  name: string;
}

export interface KanbanCustomerInput {
  id: string;
  name: string;
  code: string | null;
  ownerId: string | null;
  ownerName: string | null;
  leadSourceId: string | null;
  province: string | null;
  stageId: string | null;
  createdAt: Date;
  /** ISO — tương tác gần nhất, cùng cách tính cột "Tương tác gần nhất" của danh sách khách; null = chưa có. */
  lastInteractionAt: string | null;
  openDeals: number;
  /** Người xem sửa được khách này (kéo đổi stage). */
  canMove: boolean;
  /** Nhóm khách (EXC-2176) — null / không có = "Chưa có nhóm". */
  customerGroupId?: string | null;
  groupName?: string | null;
}

export interface KanbanFilter {
  /** id người phụ trách, FILTER_NONE = chưa có, "" / null = tất cả. */
  ownerId?: string | null;
  leadSourceId?: string | null;
  province?: string | null;
  /** Nhóm khách (EXC-2176): id nhóm, FILTER_NONE = chưa có nhóm, "" / null = tất cả. */
  customerGroupId?: string | null;
  /** Ô tìm (góp ý binh.lt, EXC-2176): khớp tên hoặc mã khách, không phân biệt dấu / hoa thường; "" / null = không lọc. */
  q?: string | null;
}

/** Độ dài tối đa ô tìm trên Kanban khách. */
export const KANBAN_SEARCH_MAX = 100;

/** Tên / mã khách chứa chuỗi tìm (bỏ dấu: "nguyen" ra "Nguyễn"). Chuỗi tìm rỗng = khớp hết. */
export function matchesCustomerSearch(c: { name: string; code?: string | null }, q: string | null | undefined): boolean {
  const key = q ? foldText(q) : "";
  if (!key) return true;
  return foldText(c.name).includes(key) || (c.code ? foldText(c.code).includes(key) : false);
}

/** Bình luận mới nhất của khách (thẻ Kanban): nội dung đã bỏ định dạng, người viết, thời điểm ISO. */
export interface KanbanCommentPreview {
  text: string;
  authorName: string;
  createdAt: string;
}

export interface KanbanCard {
  id: string;
  name: string;
  code: string | null;
  ownerName: string | null;
  openDeals: number;
  lastInteractionAt: string | null;
  canMove: boolean;
  /** null = khách chưa có bình luận (thẻ không hiện dòng bình luận). */
  latestComment: KanbanCommentPreview | null;
  /** Nhãn nhóm khách trên thẻ (EXC-2176); null = chưa có nhóm (không hiện). */
  groupName: string | null;
  /** Tên Product line khách đã dùng (EXC-2176) — chỉ nạp cho thẻ đang hiện; rỗng = không hiện. */
  productLines: string[];
}

export interface KanbanColumn {
  id: string;
  name: string;
  /** Tổng số khách của cột (sau lọc) — có thể lớn hơn số thẻ đang hiện. */
  count: number;
  cards: KanbanCard[];
}

export interface CustomerKanban {
  columns: KanbanColumn[];
}

/** Cột của khách: stage còn tồn tại → cột đó; chưa có stage / stage lạ → stage đầu tiên (spec mục 6, mục 9). */
export function effectiveStageId(stageId: string | null | undefined, stages: readonly StageRef[]): string | null {
  if (stages.length === 0) return null;
  if (stageId && stages.some((s) => s.id === stageId)) return stageId;
  return stages[0].id;
}

/** Bỏ dấu + chữ thường — so tên tỉnh / tên stage nhập tay ("Hà Nội" = "ha noi"). */
export function foldText(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").trim().toLowerCase().replace(/\s+/g, " ");
}

/** Tên stage trùng trong space (không phân biệt hoa thường / dấu cách thừa); `exceptId` = stage đang sửa. */
export function isDuplicateStageName(name: string, stages: readonly StageRef[], exceptId?: string): boolean {
  const key = name.trim().toLowerCase().replace(/\s+/g, " ");
  return stages.some((s) => s.id !== exceptId && s.name.trim().toLowerCase().replace(/\s+/g, " ") === key);
}

function matchValue(filter: string | null | undefined, value: string | null): boolean {
  if (!filter) return true;
  if (filter === FILTER_NONE) return !value;
  return value === filter;
}

/**
 * Điều kiện cột khoá ngoại (sale / nguồn) để lọc ngay ở DB: undefined = không lọc, null = "chưa có".
 * Cùng nghĩa với matchValue để số đếm khớp nhau.
 */
export function fkFilterWhere(filter: string | null | undefined): string | null | undefined {
  if (!filter) return undefined;
  return filter === FILTER_NONE ? null : filter;
}

export function matchesFilter(
  c: Pick<KanbanCustomerInput, "name" | "code" | "ownerId" | "leadSourceId" | "province" | "customerGroupId">,
  f: KanbanFilter,
): boolean {
  if (!matchesCustomerSearch(c, f.q)) return false;
  if (!matchValue(f.ownerId, c.ownerId)) return false;
  if (!matchValue(f.leadSourceId, c.leadSourceId)) return false;
  if (!matchValue(f.customerGroupId, c.customerGroupId ?? null)) return false;
  if (f.province) {
    const p = c.province?.trim() ? foldText(c.province) : null;
    if (f.province === FILTER_NONE ? p !== null : p !== foldText(f.province)) return false;
  }
  return true;
}

/**
 * Số khách theo từng lựa chọn của ô lọc Kanban (EXC-2193). Khoá = id sale / nguồn / nhóm, tỉnh = provinceKey(tên);
 * FILTER_NONE = khách chưa có thông tin đó. Lựa chọn không có trong bảng = 0 khách.
 */
export interface KanbanFilterCounts {
  /** Tổng khách của tab — số của "Tất cả". */
  total: number;
  owner: Record<string, number>;
  source: Record<string, number>;
  province: Record<string, number>;
  group: Record<string, number>;
}

/** Khoá đếm của tỉnh: gộp cách viết khác dấu / hoa thường, giống luật lọc tỉnh; trống = FILTER_NONE. */
export function provinceKey(province: string | null | undefined): string {
  return province?.trim() ? foldText(province) : FILTER_NONE;
}

/**
 * Đếm trên MỌI khách đưa vào (toàn bộ khách của tab), không theo ô tìm hay ô lọc khác — PO chốt EXC-2193 G1: số ổn định để
 * so giữa các sale / nguồn. Muốn đổi tập đếm thì đổi danh sách truyền vào, không đổi hàm.
 */
export function countKanbanFilterOptions(
  customers: readonly Pick<KanbanCustomerInput, "ownerId" | "leadSourceId" | "province" | "customerGroupId">[],
): KanbanFilterCounts {
  const out: KanbanFilterCounts = { total: customers.length, owner: {}, source: {}, province: {}, group: {} };
  const add = (bucket: Record<string, number>, key: string) => {
    bucket[key] = (bucket[key] ?? 0) + 1;
  };
  for (const c of customers) {
    add(out.owner, c.ownerId || FILTER_NONE);
    add(out.source, c.leadSourceId || FILTER_NONE);
    add(out.province, provinceKey(c.province));
    add(out.group, c.customerGroupId || FILTER_NONE);
  }
  return out;
}

/** Nhãn lựa chọn kèm số khách: "Facebook (30)"; lựa chọn không có khách vẫn hiện "(0)" (EXC-2193 G3). */
export function labelWithCount(label: string, count: number | undefined): string {
  return `${label} (${(count ?? 0).toLocaleString("vi-VN")})`;
}

/**
 * Dựng bảng Kanban: lọc theo ô tìm / sale / nguồn / tỉnh / nhóm, chia cột theo stage, đếm đủ tổng mỗi cột nhưng chỉ giữ
 * `limit` thẻ đầu (mới tạo trước). Bình luận mới nhất gắn sau (attachLatestComments) — chỉ cho thẻ đang hiện.
 */
export function buildCustomerKanban(
  stages: readonly StageRef[],
  customers: readonly KanbanCustomerInput[],
  filter: KanbanFilter,
  limit = KANBAN_COLUMN_LIMIT,
): CustomerKanban {
  const columns: KanbanColumn[] = stages.map((s) => ({ id: s.id, name: s.name, count: 0, cards: [] }));
  const byId = new Map(columns.map((c) => [c.id, c]));
  const sorted = [...customers].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.name.localeCompare(b.name, "vi"));
  for (const c of sorted) {
    if (!matchesFilter(c, filter)) continue;
    const colId = effectiveStageId(c.stageId, stages);
    const col = colId ? byId.get(colId) : undefined;
    if (!col) continue;
    col.count += 1;
    if (col.cards.length < limit) {
      col.cards.push({
        id: c.id,
        name: c.name,
        code: c.code,
        ownerName: c.ownerName,
        openDeals: c.openDeals,
        lastInteractionAt: c.lastInteractionAt,
        canMove: c.canMove,
        latestComment: null,
        groupName: c.groupName ?? null,
        productLines: [],
      });
    }
  }
  return { columns };
}

/** Id khách của các thẻ đang hiện (không phải toàn bộ khách đã lọc) — để lấy bình luận theo lô. */
export function visibleCardIds(columns: readonly KanbanColumn[]): string[] {
  return columns.flatMap((c) => c.cards.map((x) => x.id));
}

/** Gắn bình luận mới nhất vào thẻ; khách không có trong `byCustomer` → null. */
export function attachLatestComments(
  columns: readonly KanbanColumn[],
  byCustomer: ReadonlyMap<string, KanbanCommentPreview>,
): KanbanColumn[] {
  return columns.map((c) => ({ ...c, cards: c.cards.map((x) => ({ ...x, latestComment: byCustomer.get(x.id) ?? null })) }));
}

/** Gắn tên Product line đã dùng vào thẻ (EXC-2176); khách không có trong `byCustomer` → rỗng. */
export function attachProductLines(
  columns: readonly KanbanColumn[],
  byCustomer: ReadonlyMap<string, readonly string[]>,
): KanbanColumn[] {
  return columns.map((c) => ({ ...c, cards: c.cards.map((x) => ({ ...x, productLines: [...(byCustomer.get(x.id) ?? [])] })) }));
}

/** Tổng số khách trên bảng (sau lọc) = tổng số đếm các cột. */
export function kanbanTotal(columns: readonly KanbanColumn[]): number {
  return columns.reduce((s, c) => s + c.count, 0);
}

/**
 * Bình luận lưu dạng HTML (rich text) → 1 đoạn chữ thường cho thẻ: bỏ thẻ, giải mã ký tự cơ bản, gộp khoảng trắng.
 * Chỉ có ảnh / video (không chữ) → "[Hình ảnh / tệp đính kèm]" để thẻ vẫn báo là có bình luận.
 */
export function commentPreviewText(html: string, max = COMMENT_PREVIEW_MAX): string {
  const text = html
    .replace(/<\/(p|div|li|h[1-6])>|<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return /<(img|video|a)\b/i.test(html) ? "[Hình ảnh / tệp đính kèm]" : "";
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/**
 * Ô "Sale phụ trách" (EXC-2048 G2): đường dẫn đã có lọc (kể cả "Tất cả") → giữ đúng lọc đó; chưa có → người đang đăng nhập
 * nếu có trong danh sách sale, không thì "Tất cả". Trả `value` cho ô chọn và `ownerId` để lọc (null = không lọc).
 */
export function resolveOwnerFilter(
  urlOwner: string,
  meId: string,
  memberIds: readonly string[],
): { value: string; ownerId: string | null } {
  const raw = urlOwner.trim();
  if (raw === FILTER_ALL) return { value: FILTER_ALL, ownerId: null };
  if (raw) return { value: raw, ownerId: raw };
  if (memberIds.includes(meId)) return { value: meId, ownerId: meId };
  return { value: FILTER_ALL, ownerId: null };
}

/** Kéo thẻ `cardId` sang cột `toId` (trên client, chờ server lưu): đổi cột + số đếm; không đổi gì nếu cùng cột / không thấy. */
export function moveCard(columns: readonly KanbanColumn[], cardId: string, toId: string): KanbanColumn[] | null {
  const from = columns.find((c) => c.cards.some((x) => x.id === cardId));
  const to = columns.find((c) => c.id === toId);
  if (!from || !to || from.id === to.id) return null;
  const card = from.cards.find((x) => x.id === cardId)!;
  return columns.map((c) => {
    if (c.id === from.id) return { ...c, count: Math.max(0, c.count - 1), cards: c.cards.filter((x) => x.id !== cardId) };
    if (c.id === to.id) return { ...c, count: c.count + 1, cards: [card, ...c.cards] };
    return c;
  });
}

/** Sắp lại danh sách: đưa phần tử ở `from` tới vị trí `to` (kéo tay nắm trong Settings). Chỉ số sai → giữ nguyên. */
export function reorderIds(ids: readonly string[], from: number, to: number): string[] {
  const out = [...ids];
  if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out;
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

/** Stage khách về khi xoá `deletedId`: stage đầu tiên trong số stage còn lại; null = không còn stage nào (không được xoá). */
export function fallbackStageAfterDelete<T extends StageRef>(stages: readonly T[], deletedId: string): T | null {
  return stages.find((s) => s.id !== deletedId) ?? null;
}

/** Ngày tương tác trên thẻ: "dd/mm/yyyy" giờ VN, chưa có → "Chưa có". */
export function formatInteractionDate(iso: string | null): string {
  if (!iso) return "Chưa có";
  const t = new Date(iso);
  if (!Number.isFinite(t.getTime())) return "Chưa có";
  const [y, m, d] = vnYmd(t).split("-");
  return `${d}/${m}/${y}`;
}

/** Các ô sửa được trong panel Kanban (EXC-2176): PIC, nhóm, Product line, stage — "" = trống. */
export interface KanbanPanelDraft {
  ownerId: string;
  groupId: string;
  lineIds: string[];
  stageId: string;
}

export interface KanbanPanelSavePlan {
  /** Gửi updateCustomer (PIC / nhóm / Product line) — null = các ô này không đổi. */
  patch: { ownerId?: string | null; customerGroupId: string | null; productLineIds: string[] } | null;
  /** Đổi stage qua moveCustomerStage (cùng luật với kéo thẻ — góp ý binh.lt) — null = giữ stage. */
  stageId: string | null;
}

/**
 * Bấm "Lưu" trong panel: tách phần đổi thông tin khách và phần đổi stage. Chỉ gửi PIC khi người xem được đổi PIC và thật sự đổi —
 * không thì server coi là đổi PIC và chặn (giữ luật đổi PIC, spec G5).
 */
export function kanbanPanelSavePlan(draft: KanbanPanelDraft, base: KanbanPanelDraft, canReassign: boolean): KanbanPanelSavePlan {
  const ownerChanged = canReassign && draft.ownerId !== base.ownerId;
  const infoChanged = ownerChanged || draft.groupId !== base.groupId || !sameIdSet(draft.lineIds, base.lineIds);
  return {
    patch: infoChanged
      ? { ...(ownerChanged ? { ownerId: draft.ownerId || null } : {}), customerGroupId: draft.groupId || null, productLineIds: draft.lineIds }
      : null,
    stageId: draft.stageId && draft.stageId !== base.stageId ? draft.stageId : null,
  };
}

// ========== Tự điền ngày khi kéo khách vào stage (EXC-2218) ==========

/** Lựa chọn "Không điền" của ô "Tự điền ngày vào trường" (Settings > Stage khách hàng). */
export const STAGE_DATE_FIELD_NONE = "";
export const STAGE_DATE_FIELD_INVALID = "Trường đã chọn không còn là trường Ngày của khách hàng — tải lại trang";

/** Định nghĩa trường tuỳ chỉnh tối thiểu để xét có dùng làm "trường Ngày của khách" được không. */
export interface StageDateFieldDef {
  id: string;
  spaceId: string;
  entity: string;
  type: string;
}

/** Trường dùng được cho stage: cùng space, trường của khách hàng, dạng Ngày. */
export function isStageDateField(field: StageDateFieldDef | null | undefined, spaceId: string): field is StageDateFieldDef {
  return !!field && field.spaceId === spaceId && field.entity === "customer" && field.type === "DATE";
}

/** Tiêu đề nhóm trường tuỳ chỉnh trong ô chọn "Tự điền ngày" (arena còn nhóm mốc ngày cố định CRM / ARX / Ranking — đã bỏ). */
export const STAGE_DATE_GROUP_CUSTOM = "Trường tuỳ chỉnh";

/** Lựa chọn của ô "Tự điền ngày vào trường": Không điền → trường tuỳ chỉnh dạng Ngày của khách. */
export function stageDateFieldOptions(customFields: readonly { id: string; name: string }[]): { value: string; label: string; group?: string }[] {
  return [
    { value: STAGE_DATE_FIELD_NONE, label: "Không điền" },
    ...customFields.map((f) => ({ value: f.id, label: f.name, group: STAGE_DATE_GROUP_CUSTOM })),
  ];
}

/**
 * EXC-2251: câu gợi ý "Tạo trường dạng Ngày…" chỉ hiện khi ô chọn không có lựa chọn nào ngoài "Không điền"
 * (space chưa có trường Ngày tuỳ chỉnh nào của khách).
 */
export function showStageDateFieldHint(options: readonly { value: string }[]): boolean {
  return !options.some((o) => o.value !== STAGE_DATE_FIELD_NONE);
}

/**
 * id trường đang gắn của stage để hiện trên ô chọn: trường đã xoá / đổi kiểu → "Không điền" (spec mục 9).
 */
export function effectiveStageDateFieldId(dateFieldId: string | null | undefined, validFieldIds: readonly string[]): string {
  if (!dateFieldId) return STAGE_DATE_FIELD_NONE;
  return validFieldIds.includes(dateFieldId) ? dateFieldId : STAGE_DATE_FIELD_NONE;
}

/**
 * Ngày cần ghi vào trường Ngày của stage đích khi khách được kéo vào ("YYYY-MM-DD", giờ VN — cùng định dạng ô Ngày sửa tay);
 * null = không ghi gì. Chỉ điền khi stage có gắn trường hợp lệ và trường đang trống — đã có ngày (kéo trước / nhập tay) thì giữ
 * nguyên (spec G2). Chỉ xét stage đích, không điền stage ở giữa khi kéo nhảy cóc (spec mục 2).
 */
export function stageAutoFillDate(
  field: StageDateFieldDef | null | undefined,
  spaceId: string,
  currentValue: string | null | undefined,
  now: Date,
): string | null {
  if (!isStageDateField(field, spaceId)) return null;
  if (currentValue && currentValue.trim()) return null;
  return vnYmd(now);
}
