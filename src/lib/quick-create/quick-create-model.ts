// Luật thuần của nút "Tạo việc" nhanh (EXC-1731): loại việc được chọn (chỉ User Story / Task), space chọn sẵn, điều kiện bấm "Tạo",
// mã việc hiển thị. Dùng được cả client, server và test (không import db).

export type QuickCreateKind = "story" | "task";

export interface QuickCreateType {
  id: string;
  kind: QuickCreateKind;
  /** Nhãn trên ô Loại: "User Story" / "Việc chính" (loại Task — OGS-163; không dùng tên gốc trong space, vd "Story"). */
  label: string;
}

export interface QuickCreateSpace {
  id: string;
  name: string;
  key: string;
  /** Space.type (SCRUM / CRM…) — OGS-132: Task ở space CRM luôn form gọn (ẩn Sprint, Giờ công dự kiến). */
  type?: string;
  types: QuickCreateType[];
  /**
   * OGS-131: space CRM ("Clients" — việc làm cho khách) → form có ô Khách hàng (bắt buộc), Dự án / Deal (tuỳ chọn, lọc theo khách).
   * Không có / false = space thường.
   */
  requiresCustomer?: boolean;
}

/** Câu báo khi tạo task ở space CRM mà chưa chọn khách (OGS-131 AC2) — form và server dùng chung. */
export const QUICK_CREATE_CUSTOMER_REQUIRED = "Chọn khách hàng";

/** Lỗi ô Khách hàng: space cần khách mà chưa chọn → câu báo; còn lại null. */
export function quickCreateCustomerError(
  space: Pick<QuickCreateSpace, "requiresCustomer"> | null | undefined,
  customerId: string | null | undefined,
): string | null {
  return space?.requiresCustomer && !customerId?.trim() ? QUICK_CREATE_CUSTOMER_REQUIRED : null;
}

/** Nhãn 1 dòng ở ô Dự án / Deal: "PRJ005 · Tên"; chưa có mã → chỉ tên. */
export function quickCreateCodeLabel(code: string | null | undefined, name: string): string {
  return code ? `${code} · ${name}` : name;
}

const STORY_TYPE = /^(user )?story$/i;
const TASK_TYPE = /^task$/i;
// OGS-163: loại Task hiện "Việc chính" ở form tạo việc (thuật ngữ OGS-161); nơi khác vẫn ghi "Task".
const KIND_LABEL: Record<QuickCreateKind, string> = { story: "User Story", task: "Việc chính" };

export const QUICK_CREATE_DEFAULT_KIND: QuickCreateKind = "story";

export function quickCreateKindOf(name: string): QuickCreateKind | null {
  const trimmed = name.trim();
  if (STORY_TYPE.test(trimmed)) return "story";
  if (TASK_TYPE.test(trimmed)) return "task";
  return null;
}

/**
 * Loại User Story / Task của 1 space (theo thứ tự sortOrder đã sắp sẵn), mỗi loại tối đa 1 dòng — space có cả "Story" lẫn
 * "User Story" thì lấy dòng đầu. User Story luôn đứng trước. Space không có loại nào → [] (spec mục 9: ẩn khỏi danh sách Space).
 */
export function quickCreateTypes(types: readonly { id: string; name: string }[]): QuickCreateType[] {
  const picked = new Map<QuickCreateKind, QuickCreateType>();
  for (const type of types) {
    const kind = quickCreateKindOf(type.name);
    if (kind && !picked.has(kind)) picked.set(kind, { id: type.id, kind, label: KIND_LABEL[kind] });
  }
  return (["story", "task"] as const).flatMap((kind) => picked.get(kind) ?? []);
}

/** Id space trong đường dẫn `/spaces/<id>/…`; ngoài space → null. */
export function spaceIdFromPath(pathname: string | null | undefined): string | null {
  const match = /^\/spaces\/([^/?#]+)/.exec(pathname ?? "");
  return match ? decodeURIComponent(match[1]) : null;
}

/** Space chọn sẵn khi mở hộp: space đang mở (nếu tạo được việc ở đó), chỉ có 1 space thì chọn luôn, còn lại để trống. */
export function initialQuickCreateSpaceId(spaces: readonly { id: string }[], currentSpaceId: string | null): string {
  if (currentSpaceId && spaces.some((s) => s.id === currentSpaceId)) return currentSpaceId;
  return spaces.length === 1 ? spaces[0].id : "";
}

/** Loại chọn sẵn của 1 space: User Story nếu có, không thì loại duy nhất còn lại. */
export function initialQuickCreateTypeId(space: QuickCreateSpace | null | undefined): string {
  if (!space) return "";
  return (space.types.find((t) => t.kind === QUICK_CREATE_DEFAULT_KIND) ?? space.types[0])?.id ?? "";
}

/**
 * OGS-235: Người làm điền sẵn khi mở form Tạo việc / đổi space = người tạo, nếu người tạo có trong danh sách chọn của space (không có —
 * vd Admin không là thành viên — thì để "Chưa giao", tránh lỗi "không phải thành viên" khi lưu).
 * OGS-243: có người gợi ý (Tạo việc từ cảnh báo) và người đó có trong danh sách chọn → người gợi ý; không thì như trên.
 */
export function defaultQuickAssignee(
  viewerId: string | null | undefined,
  members: readonly { id: string }[],
  suggestedId: string | null = null,
): string {
  if (suggestedId && members.some((m) => m.id === suggestedId)) return suggestedId;
  return viewerId && members.some((m) => m.id === viewerId) ? viewerId : "";
}

/** Nút "Tạo" bấm được: đủ Space, Loại, Tên (không chỉ khoảng trắng) và không đang lưu. */
export function canSubmitQuickCreate(input: { spaceId: string; typeId: string; title: string; saving: boolean }): boolean {
  return Boolean(input.spaceId && input.typeId && input.title.trim()) && !input.saving;
}

// Ảnh / video / bảng chèn vào editor không có chữ nhưng vẫn là mô tả thật — không được coi là rỗng.
const MEDIA_TAG = /<(img|video|iframe|table|hr)\b/i;

/**
 * Mô tả gửi lên: editor trống vẫn trả "<p></p>" / "<p><br></p>" / "&nbsp;" — HTML không có chữ (và không có ảnh / video)
 * coi là chưa nhập → undefined, để việc không mang mô tả rác.
 */
export function quickCreateDescription(html: string | null | undefined): string | undefined {
  if (!html) return undefined;
  if (MEDIA_TAG.test(html)) return html;
  const text = html
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .trim();
  return text ? html : undefined;
}

/** Mã việc hiển thị, vd "EXC-12"; chưa có số → chỉ mã space. */
export function quickCreateCode(spaceKey: string, taskNumber: number | null | undefined): string {
  return taskNumber == null ? spaceKey : `${spaceKey}-${taskNumber}`;
}

/** Trang chi tiết của việc vừa tạo (link "Mở việc"). */
export function quickCreateItemHref(spaceId: string, itemId: string): string {
  return `/spaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(itemId)}`;
}

export interface QuickCreateSprint {
  id: string;
  /** Nhãn trên ô Sprint, vd "Sprint 12 (01/12–07/12) · đang chạy". */
  label: string;
}

const ddmm = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/**
 * Sprint chọn được (góp ý binh.lt 2026-11-26): chỉ sprint chưa kết thúc, sprint đang chạy đứng đầu, còn lại giữ thứ tự đã sắp
 * (ngày bắt đầu). `current` do server tính (isCurrentSprint) để hàm này không phụ thuộc giờ.
 */
export function quickCreateSprints(
  rows: readonly { id: string; name: string; status: string; startDate: Date | null; endDate: Date | null; current: boolean }[],
): QuickCreateSprint[] {
  return rows
    .filter((s) => s.status !== "COMPLETED")
    .map((s, index) => ({ s, index }))
    .sort((a, b) => Number(b.s.current) - Number(a.s.current) || a.index - b.index)
    .map(({ s }) => {
      const range = s.startDate && s.endDate ? ` (${ddmm(s.startDate)}–${ddmm(s.endDate)})` : "";
      return { id: s.id, label: `${s.name}${range}${s.current ? " · đang chạy" : ""}` };
    });
}
