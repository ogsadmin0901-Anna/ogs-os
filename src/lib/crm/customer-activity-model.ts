// Tương tác với khách (OGS-65) — THUẦN, dùng được cả server lẫn client. Test: customer-activity-model.test.ts.
//  - Loại: form mới chỉ có Họp / Gọi / Email / Ghi chú; loại cũ (Nhắn tin / Ghé thăm) vẫn hiển thị.
//  - Bộ lọc Dòng thời gian: Tất cả / Họp / Gọi / Email / Ghi chú / Hệ thống; mỗi dòng có nhãn nguồn "Ghi tay" / "Hệ thống".
//  - Người tham gia: nhân viên OS (user), đầu mối của khách (contact), tên gõ tự do (text) — lưu Json.
//  - Link tài liệu: { loại, tên, url, hạn chế } — chỉ http(s); tài liệu hạn chế che Ở MÁY CHỦ (không gửi tên / url xuống trình duyệt)
//    với người không thuộc nhóm: người nhập, người tham gia là nhân viên OS, PIC của khách, quản trị space CRM.

// ---------- Loại tương tác ----------

/** Loại chọn được ở form mới (đúng thứ tự hiển thị). */
export const INTERACTION_TYPES = ["MEETING", "CALL", "EMAIL", "NOTE"] as const;
export type InteractionType = (typeof INTERACTION_TYPES)[number];

/** Mọi loại có trong DB (cả loại cũ). */
export const ALL_ACTIVITY_TYPES = ["CALL", "MEETING", "EMAIL", "MESSAGE", "VISIT", "NOTE"] as const;
export type ActivityTypeKey = (typeof ALL_ACTIVITY_TYPES)[number];

export const ACTIVITY_TYPE_LABEL: Record<ActivityTypeKey, string> = {
  MEETING: "Họp",
  CALL: "Gọi",
  EMAIL: "Email",
  NOTE: "Ghi chú",
  MESSAGE: "Nhắn tin",
  VISIT: "Ghé thăm",
};

export function activityTypeLabel(type: string): string {
  return (ACTIVITY_TYPE_LABEL as Record<string, string>)[type] ?? type;
}

export const isInteractionType = (value: unknown): value is InteractionType =>
  typeof value === "string" && (INTERACTION_TYPES as readonly string[]).includes(value);

/**
 * Loại cho ô chọn của form: 4 loại mới; sửa tương tác cũ loại Nhắn tin / Ghé thăm thì giữ thêm loại đó (không ép đổi loại).
 */
export function formActivityTypes(current?: string | null): ActivityTypeKey[] {
  const list: ActivityTypeKey[] = [...INTERACTION_TYPES];
  if (current && !isInteractionType(current) && (ALL_ACTIVITY_TYPES as readonly string[]).includes(current)) list.push(current as ActivityTypeKey);
  return list;
}

// ---------- Bộ lọc dòng thời gian + nhãn nguồn ----------

export type InteractionFilter = "all" | InteractionType | "system";

export const INTERACTION_FILTERS: readonly { key: InteractionFilter; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "MEETING", label: "Họp" },
  { key: "CALL", label: "Gọi" },
  { key: "EMAIL", label: "Email" },
  { key: "NOTE", label: "Ghi chú" },
  { key: "system", label: "Hệ thống" },
];

export function parseInteractionFilter(raw: unknown): InteractionFilter {
  if (raw === "system" || isInteractionType(raw)) return raw;
  return "all";
}

/** Loại sự kiện trên dòng thời gian (crm-customer-timeline.ts). */
export type TimelineEventKind = "deal_created" | "deal_change" | "deal_comment" | "comment" | "activity" | "change";

export type TimelineSource = "manual" | "system";

export const TIMELINE_SOURCE_LABEL: Record<TimelineSource, string> = { manual: "Ghi tay", system: "Hệ thống" };

/** Người gõ (tương tác, bình luận) = Ghi tay; hệ thống tự ghi (tạo / đổi deal, đổi thông tin khách) = Hệ thống. */
export function timelineSource(kind: TimelineEventKind): TimelineSource {
  return kind === "deal_created" || kind === "deal_change" || kind === "change" ? "system" : "manual";
}

/** Nguồn cần truy vấn cho 1 bộ lọc — lọc ở máy chủ, chỉ truy vấn nguồn cần. */
export interface TimelineQueryPlan {
  /** null = không lấy tương tác; [] = mọi loại; còn lại = chỉ các loại này. */
  activityTypes: ActivityTypeKey[] | null;
  comments: boolean;
  dealComments: boolean;
  deals: boolean;
  changes: boolean;
}

export function timelineQueryPlan(filter: InteractionFilter): TimelineQueryPlan {
  if (filter === "all") return { activityTypes: [], comments: true, dealComments: true, deals: true, changes: true };
  if (filter === "system") return { activityTypes: null, comments: false, dealComments: false, deals: true, changes: true };
  return { activityTypes: [filter], comments: false, dealComments: false, deals: false, changes: false };
}

// ---------- Người tham gia ----------

export type ParticipantKind = "user" | "contact" | "text";

/** Dạng lưu trong DB: user / contact có id (+ tên lúc lưu, để còn tên khi đã xoá); text chỉ có tên. */
export interface StoredParticipant {
  kind: ParticipantKind;
  id?: string;
  name: string;
}

export const PARTICIPANTS_MAX = 30;
export const PARTICIPANT_NAME_MAX = 120;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const cleanName = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");

/** Json trong DB → danh sách hợp lệ (bỏ phần tử hỏng, không ném lỗi). */
export function parseStoredParticipants(json: unknown): StoredParticipant[] {
  if (!Array.isArray(json)) return [];
  const out: StoredParticipant[] = [];
  for (const raw of json) {
    if (!isRecord(raw)) continue;
    const kind = raw.kind;
    const name = cleanName(raw.name, PARTICIPANT_NAME_MAX);
    if (kind === "text") {
      if (name) out.push({ kind, name });
    } else if ((kind === "user" || kind === "contact") && typeof raw.id === "string" && raw.id) {
      out.push({ kind, id: raw.id, name });
    }
  }
  return out;
}

/** Bỏ trùng (cùng user / contact, cùng tên gõ tay không phân biệt hoa thường), giữ thứ tự, tối đa PARTICIPANTS_MAX. */
export function dedupeParticipants(list: readonly StoredParticipant[]): StoredParticipant[] {
  const seen = new Set<string>();
  const out: StoredParticipant[] = [];
  for (const p of list) {
    const key = p.kind === "text" ? `text:${p.name.toLocaleLowerCase("vi")}` : `${p.kind}:${p.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
    if (out.length >= PARTICIPANTS_MAX) break;
  }
  return out;
}

export function participantUserIds(list: readonly StoredParticipant[]): string[] {
  return list.filter((p) => p.kind === "user" && p.id).map((p) => p.id as string);
}

// ---------- Tài liệu ----------

export const DOCUMENT_KINDS = ["MINUTES", "BRIEF", "QUOTE", "OTHER"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_KIND_LABEL: Record<DocumentKind, string> = {
  MINUTES: "Biên bản",
  BRIEF: "Brief",
  QUOTE: "Báo giá",
  OTHER: "Khác",
};

export const isDocumentKind = (v: unknown): v is DocumentKind => typeof v === "string" && (DOCUMENT_KINDS as readonly string[]).includes(v);

export interface ActivityDocument {
  kind: DocumentKind;
  name: string;
  url: string;
  restricted: boolean;
}

export const DOCUMENTS_MAX = 20;
export const DOCUMENT_NAME_MAX = 200;
export const DOCUMENT_URL_MAX = 2000;

export const URL_REQUIRED = "Nhập link tài liệu";
export const URL_INVALID = "Link chưa đúng — dán link đầy đủ bắt đầu bằng http:// hoặc https://";
export const URL_TOO_LONG = `Link dài quá ${DOCUMENT_URL_MAX} ký tự`;

/** Lỗi của ô link (null = hợp lệ). Chỉ nhận http / https có tên miền — chặn javascript:, data:… */
export function documentUrlError(raw: string): string | null {
  const url = raw.trim();
  if (!url) return URL_REQUIRED;
  if (url.length > DOCUMENT_URL_MAX) return URL_TOO_LONG;
  if (/\s/.test(url)) return URL_INVALID;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return URL_INVALID;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return URL_INVALID;
  // Có tên miền dạng "a.b" (chặn "https://abc" gõ dở).
  if (!parsed.hostname.includes(".")) return URL_INVALID;
  return null;
}

/** Tên hiển thị khi người nhập bỏ trống tên: "Báo giá". */
export function documentDisplayName(doc: Pick<ActivityDocument, "kind" | "name">): string {
  return doc.name.trim() || DOCUMENT_KIND_LABEL[doc.kind];
}

/** Json trong DB → danh sách hợp lệ (bỏ link hỏng — không bao giờ trả link không phải http(s)). */
export function parseStoredDocuments(json: unknown): ActivityDocument[] {
  if (!Array.isArray(json)) return [];
  const out: ActivityDocument[] = [];
  for (const raw of json) {
    if (!isRecord(raw)) continue;
    const url = typeof raw.url === "string" ? raw.url.trim() : "";
    if (documentUrlError(url)) continue;
    out.push({
      kind: isDocumentKind(raw.kind) ? raw.kind : "OTHER",
      name: cleanName(raw.name, DOCUMENT_NAME_MAX),
      url,
      restricted: raw.restricted === true,
    });
  }
  return out.slice(0, DOCUMENTS_MAX);
}

/** Người xem + tương tác → có xem được tài liệu hạn chế không (mục 8 spec OGS-65). */
export function canSeeRestrictedDocuments(
  viewer: { userId: string; isSpaceAdmin: boolean },
  row: { createdById: string; participantUserIds: readonly string[]; customerOwnerId: string | null },
): boolean {
  if (viewer.isSpaceAdmin) return true;
  if (row.createdById === viewer.userId) return true;
  if (row.customerOwnerId && row.customerOwnerId === viewer.userId) return true;
  return row.participantUserIds.includes(viewer.userId);
}

export interface VisibleDocuments {
  items: ActivityDocument[];
  /** Số tài liệu hạn chế đã che (không có tên / url). */
  hiddenCount: number;
}

/** Che tài liệu hạn chế: người không có quyền chỉ nhận số lượng. */
export function maskDocuments(docs: readonly ActivityDocument[], canSeeRestricted: boolean): VisibleDocuments {
  if (canSeeRestricted) return { items: [...docs], hiddenCount: 0 };
  const items = docs.filter((d) => !d.restricted);
  return { items, hiddenCount: docs.length - items.length };
}

export function hiddenDocumentsLabel(count: number): string {
  return `${count} tài liệu hạn chế`;
}

// ---------- Task follow up ----------

export const TASK_GONE = "Task không còn";
export const TASK_HIDDEN = "Task bạn không có quyền xem";
