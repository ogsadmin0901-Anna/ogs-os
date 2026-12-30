import { addDays, isYmd, type Ymd } from "@/lib/calendar-time";
import { recurringStartDue } from "@/lib/recurrence/recurrence-model";
import { dueInstant } from "@/lib/recurrence/work-calendar-model";
import { duePatchOf, type DuePatch } from "@/lib/work-item-deadline-model";
import { workspaceFor, type WorkAreaValue } from "@/lib/tasks/task-area-model";
import { GENERAL_WORKSPACE_KEY, OS_SPACE_KEY, canonicalSpaceKey, customerIdOfKey, type PlanSpaceKey } from "@/lib/my-work-space-model";

// OGS-189 — thao tác nhanh trên màn Việc của tôi: ô tick, tấm ⋯ (sửa nhanh + "Dời sang ngày mai"), form "Việc mới". Luật THUẦN dùng
// chung server (src/actions/my-task-quick.ts) và client (src/components/my-tasks/my-task-quick-*.tsx). Test: my-task-quick-model.test.ts.
//  - Ô tick: chưa xong → Hoàn thành (luồng nút Hoàn thành 1 chạm OGS-136); Hoàn thành → bỏ tick = Cần làm. Chờ duyệt khoá với mọi người
//    (OGS-172: CEO / Admin chốt ở chi tiết việc); Đã hủy khoá. Quyền = quyền nút Hoàn thành (người làm / người phụ trách / Admin).
//  - Dời sang ngày mai: hạn mới = ngày muộn hơn giữa hạn cũ và hôm nay (giờ VN) + 1 ngày; hạn có giờ giữ giờ.
//  - Quick Add (OGS-313, thay form Việc mới): Tên · PIC · Khách · Nhãn · Ngày · Ưu tiên · Ghi chú / link; mục "Thêm" có Không gian (chỉ
//    Không gian của vai trò — getTaskCreateSetup, OGS-171). Mặc định: PIC = mình, Ngày = ngày đang xem (hạn), P1, Không gian của nhóm →
//    đang lọc → Nội bộ; có Khách · Nhãn → Không gian Khách hàng (khách 1 nhãn tự chọn nhãn, nhiều nhãn phải chọn). Ghi chú bắt đầu bằng
//    link → "Link kết quả".

// ---------- Ô tick ----------

/**
 * Ô tick của 1 dòng: "complete" = tick để hoàn thành · "reopen" = đang Hoàn thành, bỏ tick để mở lại · "review" = Chờ duyệt (khoá) ·
 * "cancelled" = Đã hủy (khoá) · "denied" = không có quyền (khoá) · "pending" = đang hỏi quyền.
 */
export type TickState = "complete" | "reopen" | "review" | "cancelled" | "denied" | "pending";

/** `allowed`: undefined = đang hỏi server, false = không được bấm, true = được (useCompleteMode khác null). */
export function tickStateOf(status: string, allowed: boolean | undefined): TickState {
  if (status === "IN_REVIEW") return "review";
  if (status === "CANCELLED") return "cancelled";
  if (allowed === undefined) return "pending";
  if (!allowed) return "denied";
  return status === "DONE" ? "reopen" : "complete";
}

/** Ô tick được bấm không. */
export const tickClickable = (state: TickState): boolean => state === "complete" || state === "reopen";

/** Trạng thái sau khi bỏ tick việc Hoàn thành. */
export const REOPEN_STATUS = "TODO" as const;

// ---------- Dời sang ngày mai ----------

export interface DueParts {
  /** Hạn "YYYY-MM-DD" (null = chưa có hạn). */
  deadline: Ymd | null;
  /** Giờ hạn "HH:mm" (GMT+7); null = chỉ ngày. */
  time: string | null;
}

/** Hạn mới khi bấm "Dời sang ngày mai": max(hạn cũ, hôm nay) + 1 ngày, giữ giờ. Chưa có hạn → ngày mai. */
export function postponeDue(due: DueParts, today: Ymd): { deadline: Ymd; time: string | null } {
  const base = due.deadline && due.deadline > today ? due.deadline : today;
  return { deadline: addDays(base, 1), time: due.deadline ? due.time : null };
}

/** Patch updateWorkItem của "Dời sang ngày mai" (deadline + deadlineAt — có giờ thì "…T14:00:00+07:00"). */
export function postponePatch(due: DueParts, today: Ymd): DuePatch {
  const next = postponeDue(due, today);
  return duePatchOf({ date: next.deadline, time: next.time ?? "" }) ?? { deadline: next.deadline, deadlineAt: null };
}

// ---------- Quick Add (OGS-313 — thay form Việc mới của OGS-189) ----------

/** Không gian người tạo được chọn (getTaskCreateSetup rút gọn). */
export interface QuickSetupArea {
  area: WorkAreaValue;
  spaces: readonly { id: string; name: string; key: string }[];
}

/**
 * 1 lựa chọn ô Không gian (mục "Thêm") của Quick Add. `value`: "space:<id>" (Nội bộ / Finance / People có space) · "area:<AREA>" (Không
 * gian được phép nhưng chưa có space — lưu để máy chủ báo "Chưa có nơi lưu…"). Không gian Khách hàng không có ở ô này: chọn Khách · Nhãn
 * là việc vào Không gian Khách hàng.
 */
export interface QuickSpaceOption {
  value: string;
  area: Exclude<WorkAreaValue, "CLIENTS">;
  spaceId: string | null;
  /** Khoá Không gian của màn (ai_os / business / finance_legal / people). */
  spaceKey: PlanSpaceKey;
  /** Tên space thật (hiện kèm khi 1 Không gian có nhiều space). */
  spaceName: string | null;
}

/**
 * Lựa chọn ô Không gian theo thứ tự Nội bộ → Finance → People → General (không có Khách hàng). OGS-355: General chỉ có khi máy chủ đưa vào
 * (cờ CREATE_STUDIO_TASK_OTHERS, mặc định bật từ OGS-384 — getTaskCreateSetup).
 */
export function quickSpaceOptions(areas: readonly QuickSetupArea[]): QuickSpaceOption[] {
  const order = ["INTERNAL", "FINANCE", "PEOPLE", "GENERAL"] as const;
  const keyOf = (area: (typeof order)[number]): PlanSpaceKey =>
    area === "FINANCE" ? "finance_legal" : area === "PEOPLE" ? "people" : area === "GENERAL" ? GENERAL_WORKSPACE_KEY : OS_SPACE_KEY;
  const options: QuickSpaceOption[] = [];
  for (const area of order) {
    const row = areas.find((a) => a.area === area);
    if (!row) continue;
    if (row.spaces.length === 0) {
      const spaceKey = keyOf(area);
      options.push({ value: `area:${area}`, area, spaceId: null, spaceKey, spaceName: null });
      continue;
    }
    const many = row.spaces.length > 1;
    // Nội bộ: AI OS (space OGS) trước, rồi các space Kinh doanh.
    const spaces = area === "INTERNAL" ? [...row.spaces].sort((a, b) => rankInternal(a.key) - rankInternal(b.key)) : row.spaces;
    for (const s of spaces) {
      const spaceKey = area === "INTERNAL" ? workspaceFor("INTERNAL", { spaceKey: s.key }) : keyOf(area);
      const sameKey = spaces.filter((x) => (area === "INTERNAL" ? workspaceFor("INTERNAL", { spaceKey: x.key }) : spaceKey) === spaceKey).length;
      options.push({ value: `space:${s.id}`, area, spaceId: s.id, spaceKey, spaceName: many && sameKey > 1 ? s.name : null });
    }
  }
  return options;
}

const rankInternal = (key: string) => (workspaceFor("INTERNAL", { spaceKey: key }) === "ai_os" ? 0 : 1);

/** Người tạo có Không gian Khách hàng (vai trò + có space Clients tạo được việc) → mới hiện ô Khách · Nhãn. */
export const quickClientsAllowed = (areas: readonly QuickSetupArea[]): boolean => areas.some((a) => a.area === "CLIENTS" && a.spaces.length > 0);

/**
 * Gợi ý nơi lưu (props của Quick Add — màn cha / trang mới OGS-318 truyền vào): Không gian của nhóm bấm + (+ space của việc trong nhóm)
 * → Không gian đang lọc. Khoá khách ("client:<id>") → chọn sẵn khách đó ở ô Khách · Nhãn.
 */
export interface QuickSpaceHint {
  /** Khoá Không gian của nhóm bấm + (spaceKeyOf). */
  groupKey?: PlanSpaceKey | null;
  /** Space thật của việc trong nhóm (nhóm Kinh doanh có nhiều space). */
  spaceId?: string | null;
  /** Ô lọc Không gian đang chọn (null = mọi Không gian). */
  selectedKey?: PlanSpaceKey | null;
}

function matchKey(options: readonly QuickSpaceOption[], key: PlanSpaceKey | null | undefined, spaceId?: string | null): QuickSpaceOption | null {
  if (!key) return null;
  key = canonicalSpaceKey(key);
  const same = options.filter((o) => canonicalSpaceKey(o.spaceKey) === key);
  return (spaceId ? same.find((o) => o.spaceId === spaceId) : undefined) ?? same[0] ?? null;
}

/** Lựa chọn mặc định của ô Không gian: của nhóm → đang lọc → Nội bộ (OS) → lựa chọn đầu ("" khi không có lựa chọn nào). */
export function defaultQuickSpaceValue(options: readonly QuickSpaceOption[], hint: QuickSpaceHint = {}): string {
  const picked =
    matchKey(options, hint.groupKey, hint.spaceId) ??
    matchKey(options, hint.selectedKey) ??
    options.find((o) => o.spaceKey === OS_SPACE_KEY) ??
    options.find((o) => o.area === "INTERNAL") ??
    options[0];
  return picked?.value ?? "";
}

/** 1 khách chọn được ở ô Khách · Nhãn (khách người tạo xem được, ở space Clients tạo được việc) + nhãn chưa ẩn. */
export interface QuickClient {
  id: string;
  name: string;
  code: string | null;
  spaceId: string;
  brands: readonly { id: string; name: string }[];
}

/** Lựa chọn ô Khách · Nhãn. brandId null = chưa chọn nhãn (khách nhiều nhãn chọn từ nhóm + / ô lọc). */
export interface QuickClientPick {
  customerId: string;
  brandId: string | null;
}

/** Khách mặc định theo gợi ý: khách của nhóm bấm + → khách đang lọc (chỉ khi khách có trong danh sách chọn được). */
export function defaultQuickClient(clients: readonly QuickClient[], hint: QuickSpaceHint = {}): QuickClientPick | null {
  for (const key of [hint.groupKey, hint.selectedKey]) {
    const id = customerIdOfKey(key);
    const client = id ? clients.find((c) => c.id === id) : undefined;
    if (client) return pickQuickClient(clients, client.id);
  }
  return null;
}

/** Chọn khách: khách chỉ có 1 nhãn → tự chọn nhãn đó; nhãn gửi kèm phải thuộc khách. Khách không có → null. */
export function pickQuickClient(clients: readonly QuickClient[], customerId: string, brandId?: string | null): QuickClientPick | null {
  const client = clients.find((c) => c.id === customerId);
  if (!client) return null;
  if (brandId && client.brands.some((b) => b.id === brandId)) return { customerId, brandId };
  return { customerId, brandId: client.brands.length === 1 ? client.brands[0].id : null };
}

/**
 * Lỗi tại ô Khách · Nhãn (null = được lưu): chỉ chặn khi khách không còn chọn được. OGS-354: Nhãn không bắt buộc — khách chưa có nhãn /
 * chưa chọn nhãn vẫn lưu được (việc chỉ gắn Khách hàng).
 */
export type QuickClientProblem = "notFound";

export function quickClientError(clients: readonly QuickClient[], pick: QuickClientPick | null): QuickClientProblem | null {
  if (!pick) return null;
  return clients.some((c) => c.id === pick.customerId) ? null : "notFound";
}

/** Giá trị 1 lựa chọn ô Khách · Nhãn: "<id khách>" (khách chưa có nhãn) · "<id khách>|<id nhãn>". */
export const quickClientValue = (pick: QuickClientPick | null): string => (pick ? (pick.brandId ? `${pick.customerId}|${pick.brandId}` : pick.customerId) : "");

export function parseQuickClientValue(value: string): QuickClientPick | null {
  if (!value) return null;
  const [customerId, brandId] = value.split("|");
  return customerId ? { customerId, brandId: brandId || null } : null;
}

/**
 * Lựa chọn của ô Khách · Nhãn (1 ô tìm): mỗi khách 1 dòng "chỉ Khách" (không nhãn — OGS-354) rồi mỗi cặp "Khách · Nhãn" 1 dòng. Tìm theo
 * tên khách, mã khách, tên nhãn.
 */
export function quickClientOptions(clients: readonly QuickClient[]): { value: string; customer: string; brand: string | null; keywords: string; disabled: boolean }[] {
  const out: { value: string; customer: string; brand: string | null; keywords: string; disabled: boolean }[] = [];
  for (const c of clients) {
    const keywords = [c.name, c.code ?? ""].join(" ").trim();
    out.push({ value: c.id, customer: c.name, brand: null, keywords, disabled: false });
    for (const b of c.brands) out.push({ value: `${c.id}|${b.id}`, customer: c.name, brand: b.name, keywords: `${keywords} ${b.name}`, disabled: false });
  }
  return out;
}

/** Nơi lưu gửi lên máy chủ: có Khách · Nhãn → Không gian Khách hàng (space theo khách); không → lựa chọn ô Không gian. */
export type QuickTarget =
  | { area: "CLIENTS"; customerId: string; brandId: string | null; spaceId: string }
  | { area: Exclude<WorkAreaValue, "CLIENTS">; spaceId: string | null };

export function quickTarget(input: {
  clients: readonly QuickClient[];
  client: QuickClientPick | null;
  space: QuickSpaceOption | null;
}): QuickTarget | null {
  const client = input.client ? input.clients.find((c) => c.id === input.client?.customerId) : undefined;
  if (input.client && client) return { area: "CLIENTS", customerId: client.id, brandId: input.client.brandId, spaceId: client.spaceId };
  if (!input.space) return null;
  return { area: input.space.area, spaceId: input.space.spaceId };
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Hạn gửi lên của Quick Add (OGS-354): ô Ngày + ô Giờ (tuỳ chọn). Không lặp: chưa có ngày → không hạn; có ngày, giờ trống → chỉ ngày (như
 * cũ); có giờ → giờ hạn GMT+7. Lặp lại (OGS-335): luôn có hạn — ngày đã chọn / hôm nay, giờ đã chọn hoặc 17:00 khi để trống.
 */
export function quickDueInput(input: { date?: string | null; time?: string | null; repeating: boolean; today: Ymd }): { deadline?: string; deadlineAt?: string } {
  const date = (input.date ?? "").trim();
  const rawTime = (input.time ?? "").trim();
  const time = HHMM.test(rawTime) ? rawTime : "";
  if (input.repeating) {
    const start = recurringStartDue(date, input.today);
    return { deadline: start.deadline, deadlineAt: (time ? dueInstant(start.deadline, time) : start.deadlineAt).toISOString() };
  }
  if (!date) return {};
  if (!time || !isYmd(date)) return { deadline: date };
  return { deadline: date, deadlineAt: dueInstant(date, time).toISOString() };
}

/** Space thật của nơi lưu (để nạp danh sách PIC = thành viên). null = chưa có space (chỉ chọn được mình). */
export const quickTargetSpaceId = (target: QuickTarget | null): string | null => target?.spaceId ?? null;

/** PIC đang chọn còn trong danh sách thành viên của nơi lưu không; không còn (đổi nơi lưu) → về mình (""). */
export function quickAssigneeValue(current: string, members: readonly { id: string }[] | null): string {
  // Chưa nạp xong danh sách → giữ lựa chọn.
  if (!current || members === null) return current;
  return members.some((m) => m.id === current) ? current : "";
}

/**
 * Ô "Ghi chú / link review": cả ô bắt đầu bằng http:// hoặc https:// → các link (tách theo khoảng trắng / xuống dòng) vào "Link kết quả";
 * chữ không phải link còn lại (nếu có) vào mô tả. Không bắt đầu bằng link → cả ô vào mô tả.
 */
export function splitQuickNote(note: string | null | undefined): { text: string; links: string[] } {
  const raw = (note ?? "").trim();
  if (!raw) return { text: "", links: [] };
  if (!HTTP_START.test(raw)) return { text: raw, links: [] };
  const links: string[] = [];
  const rest: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const words: string[] = [];
    for (const token of line.split(/\s+/).filter(Boolean)) {
      if (HTTP_TOKEN.test(token) && links.length < QUICK_LINKS_MAX && token.length <= QUICK_LINK_MAX) {
        if (!links.includes(token)) links.push(token);
      } else words.push(token);
    }
    if (words.length) rest.push(words.join(" "));
  }
  return { text: rest.join("\n"), links };
}

const HTTP_START = /^https?:\/\//i;
const HTTP_TOKEN = /^https?:\/\/[^\s]+$/i;
/** Như giới hạn resultLinks của hàm tạo lõi (40 link, 2000 ký tự / link). */
export const QUICK_LINKS_MAX = 40;
const QUICK_LINK_MAX = 2000;

/** Câu báo sau khi tạo: PIC là mình → "Đã tạo việc"; người khác → "Đã tạo, giao cho X". */
export function quickCreatedNotice(input: { viewerId: string | null; assigneeId: string | null; assigneeName: string | null }): { kind: "mine" } | { kind: "other"; name: string } {
  if (!input.assigneeId || input.assigneeId === input.viewerId) return { kind: "mine" };
  return { kind: "other", name: input.assigneeName?.trim() || "…" };
}

/** Ghi chú chữ thường → mô tả HTML (thoát ký tự, mỗi dòng 1 đoạn). Trống → undefined. */
export function quickNoteHtml(note: string | null | undefined): string | undefined {
  const text = (note ?? "").trim();
  if (!text) return undefined;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return text
    .split(/\r?\n/)
    .map((line) => `<p>${esc(line)}</p>`)
    .join("");
}

/** Ghi chú tối đa (ký tự). */
export const QUICK_NOTE_MAX = 5000;

// i18n-ignore — câu gốc server ném (bảng dịch: src/i18n/server-error-sources.ts)
export const MY_TASK_QUICK_MSG = {
  titleRequired: "Nhập tên việc.",
  reopenOnlyDone: "Chỉ bỏ đánh dấu được việc đang Hoàn thành — tải lại trang",
  /** OGS-350: ô Ngày làm (form mở từ ô ngày của Lịch). */
  startDateInvalid: "Ngày làm không hợp lệ",
} as const;
