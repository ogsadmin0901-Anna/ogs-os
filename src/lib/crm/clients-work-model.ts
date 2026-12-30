// OGS-360 — Client Studio V3 · Tab 4 "Công việc" (?tab=work): màn Công việc V3 chỉ lấy việc của khách đang chọn. THUẦN (máy chủ + trình duyệt
// + test: clients-work-model.test.ts). Lớp DB: clients-work-server.ts. Giao diện: src/components/clients/clients-work-tab.tsx.
// Luật (spec OGS-360 v2 mục 6 / 7 / 12):
//  - Kỳ như Công việc V3 (Ngày / Tuần / Tháng): việc được đếm khi có Deadline hoặc Ngày làm trong kỳ (Ngày làm cũ của việc chưa xong coi như
//    hôm nay — effectiveWorkDate, như V3). Việc không có cả 2 ngày → khối "Chưa có ngày" như V3 (việc đang mở hiện mọi kỳ; đã đóng chỉ kỳ chứa
//    ngày đóng) — KHÔNG vào số thẻ / chip, nên List / Kanban / Lịch KHÔNG hiện các việc này (số dòng = số thẻ, AC2); tab chỉ báo 1 dòng
//    "N việc chưa có ngày · không tính vào số" (review OGS-360 lượt 1). Bỏ việc Đã hủy.
//  - 4 thẻ: Tổng việc = mọi việc trong kỳ · Cần làm = chưa Xong và không Đang chờ · Đang chờ = luật thẻ Đang chờ của V3 (isV3WaitingEntry) ·
//    Xong = Hoàn thành. Cần làm + Đang chờ + Xong = Tổng việc (giả định PO — đổi thì chỉ sửa clientWorkBucket).
//  - 9 chip theo thứ tự: Tất cả · 7 nguồn (growthSourceOf(work_item.source_of_growth)) · Khác (nguồn trống / lạ). Mỗi việc đúng 1 chip;
//    Tất cả = tổng 8 chip còn lại.
//  - Bảng số 4 thẻ × 9 chip do máy chủ đếm (buildClientWorkMatrix trên mọi việc trong phạm vi — không đếm từ danh sách đã cắt 1.500). Chip hiện
//    số theo thẻ đang chọn, thẻ hiện số theo chip đang chọn. Ô tìm + ô Trạng thái + Nhóm chỉ lọc ở trình duyệt, không đổi số.
//  - Việc con hiện dưới việc cha, không đếm riêng.

import type { WorkItemStatus } from "@prisma/client";
import { isYmd, addDays, calendarWeekStart, type Ymd } from "@/lib/calendar-time";
import { isClosedStatus } from "@/lib/work-item-status";
import type { WorkWaiting } from "@/lib/work-waiting-model";
import { effectiveWorkDate } from "@/lib/work-rollover-model";
import { closedDayOf, isPlanView, monthGrid, planRange, type PlanRange, type PlanView } from "@/lib/my-work-plan-model";
import { isV3Mode, isV3WaitingEntry, type V3Mode } from "@/lib/my-work-v3-model";
import { compareInBlock, type BlockEntry } from "@/lib/my-work-group-model";
import { normalizeSearch } from "@/lib/my-work-space-model";
import { GROWTH_SOURCES, isGrowthSource, type GrowthSource } from "@/lib/crm/growth-source-model";
import type { MyWorkItemEntry, MyWorkSubtaskEntry } from "@/lib/my-work-types";
import { CONNECTOR_APP } from "@/lib/mcp/connector-app-model";
import { VIA_CLAUDE_FIELD } from "@/lib/mcp/via-claude";
import { CREATED_VIA_FIELD, creatorIdOf, isConnectorCreateLog, resolveCreationSource, type CreationSource } from "@/lib/work-item-source-model";

// ---------- Thẻ + chip ----------

export const CLIENT_WORK_CARDS = ["total", "todo", "waiting", "done"] as const;
export type ClientWorkCard = (typeof CLIENT_WORK_CARDS)[number];
export const isClientWorkCard = (v: unknown): v is ClientWorkCard => typeof v === "string" && (CLIENT_WORK_CARDS as readonly string[]).includes(v);

/** Ngăn chính của 1 việc (Tổng việc = cả 3). */
export type ClientWorkBucket = Exclude<ClientWorkCard, "total">;

/** Chip dịch vụ của 1 việc: 1 trong 7 nguồn hoặc "other" (Khác). */
export type ClientWorkService = GrowthSource | "other";
/** 9 chip theo thứ tự mockup. */
export const CLIENT_WORK_CHIPS = ["all", ...GROWTH_SOURCES, "other"] as const;
export type ClientWorkChip = (typeof CLIENT_WORK_CHIPS)[number];
export const isClientWorkChip = (v: unknown): v is ClientWorkChip => typeof v === "string" && (CLIENT_WORK_CHIPS as readonly string[]).includes(v);

/** Giá trị ?service= của chip Khác (chip nguồn = mã nguồn, Tất cả = "all"). */
export const OTHER_SERVICE = "other";

/** Nguồn đã đọc (growthSourceOf) → chip; trống / lạ → Khác. */
export const serviceOfSource = (source: GrowthSource | null | undefined): ClientWorkService => source ?? "other";

/** Ngăn của việc (chưa Hủy): Xong · Đang chờ (luật thẻ Đang chờ V3) · còn lại Cần làm. */
export function clientWorkBucket(e: { status: WorkItemStatus; waiting?: WorkWaiting | null }): ClientWorkBucket {
  if (e.status === "DONE") return "done";
  if (isV3WaitingEntry(e)) return "waiting";
  return "todo";
}

export const matchesClientWorkCard = (e: { status: WorkItemStatus; waiting?: WorkWaiting | null }, card: ClientWorkCard): boolean =>
  card === "total" || clientWorkBucket(e) === card;

export const matchesClientWorkChip = (e: { service: ClientWorkService }, chip: ClientWorkChip): boolean => chip === "all" || e.service === chip;

/** Nguồn chọn sẵn ở "＋ Tạo việc" (AC6): Tất cả → E-commerce · chip nguồn → nguồn đó · Khác → để trống. */
export function createSourceOf(chip: ClientWorkChip): GrowthSource | null {
  if (chip === "all") return "ecommerce";
  return chip === "other" ? null : chip;
}

/** Nguồn của màn Áp mẫu việc (màn đó luôn cần 1 nguồn): như Tạo việc, Khác → E-commerce. */
export const applySourceOf = (chip: ClientWorkChip): GrowthSource => createSourceOf(chip) ?? "ecommerce";

// ---------- Kỳ ----------

/** Việc thuộc kỳ ra sao: có ngày trong kỳ (đếm, xếp vào `day`) · khối "Chưa có ngày" (không đếm) · ngoài kỳ (null). */
export type ClientWorkPlace = { kind: "dated"; day: Ymd } | { kind: "noDate" } | null;

const inRange = (day: Ymd | null | undefined, range: PlanRange): day is Ymd => !!day && day >= range.start && day <= range.end;

export function clientWorkPlace(
  e: { status: WorkItemStatus; deadline: Ymd | null; startDate?: Ymd | null; closedAt?: string | null },
  range: PlanRange,
  today: Ymd,
): ClientWorkPlace {
  if (e.status === "CANCELLED") return null;
  if (!e.deadline && !e.startDate) {
    if (!isClosedStatus(e.status)) return { kind: "noDate" };
    return inRange(closedDayOf(e), range) ? { kind: "noDate" } : null;
  }
  if (inRange(e.deadline, range)) return { kind: "dated", day: e.deadline };
  const work = effectiveWorkDate(e, today);
  return inRange(work, range) ? { kind: "dated", day: work } : null;
}

// ---------- Bảng số 4 thẻ × 9 chip ----------

export type ClientWorkMatrix = Record<ClientWorkCard, Record<ClientWorkChip, number>>;

export function emptyClientWorkMatrix(): ClientWorkMatrix {
  const row = () => Object.fromEntries(CLIENT_WORK_CHIPS.map((c) => [c, 0])) as Record<ClientWorkChip, number>;
  return { total: row(), todo: row(), waiting: row(), done: row() };
}

/** 1 việc chính (đủ để đếm) — việc con không có ở đây (không đếm riêng). */
export interface ClientWorkCountRow {
  status: WorkItemStatus;
  deadline: Ymd | null;
  startDate: Ymd | null;
  waiting: WorkWaiting | null;
  service: ClientWorkService;
}

/** Đếm việc có ngày trong kỳ vào 4 thẻ × 9 chip. */
export function buildClientWorkMatrix(rows: readonly ClientWorkCountRow[], range: PlanRange, today: Ymd): ClientWorkMatrix {
  const m = emptyClientWorkMatrix();
  for (const r of rows) {
    if (clientWorkPlace(r, range, today)?.kind !== "dated") continue;
    const bucket = clientWorkBucket(r);
    for (const card of ["total", bucket] as const) {
      m[card].all += 1;
      m[card][r.service] += 1;
    }
  }
  return m;
}

/** "x% hoàn thành" của thẻ Xong = Xong ÷ Tổng việc (theo chip đang chọn), làm tròn xuống; mẫu 0 → 0. */
export function clientWorkDonePercent(m: ClientWorkMatrix, chip: ClientWorkChip): number {
  const total = m.total[chip];
  return total > 0 ? Math.floor((m.done[chip] * 100) / total) : 0;
}

// ---------- Dữ liệu tab ----------

/** Nguồn tạo việc (OGS-348 / TASK-0440): người tạo (tên) hoặc trợ lý AI. */
export type ClientWorkCreator = { kind: "person"; name: string } | { kind: "chatgpt" | "claude" | "agent" };
export type ClientWorkCreatorKey = ClientWorkCreator["kind"];

/**
 * Nhãn `.chip.source` (spec OGS-360 v3 mục 6) từ kết quả resolveCreationSource (OGS-348 — cùng luật dòng "Nguồn tạo" ở chi tiết việc):
 * người → "<Tên> tạo" · Claude → "Claude tạo" · ChatGPT → "ChatGPT tạo" · bot → "Agent tạo" · kết nối không rõ ứng dụng → "Agent tạo"
 * (giả định PO mục 12 — đổi thì chỉ sửa dòng app null) · null → không nhãn.
 */
export function clientWorkCreatorOf(source: CreationSource | null): ClientWorkCreator | null {
  if (!source) return null;
  if (source.kind === "person") return { kind: "person", name: source.name };
  if (source.kind === "agent") return { kind: "agent" };
  if (source.app === CONNECTOR_APP.claude) return { kind: "claude" };
  if (source.app === CONNECTOR_APP.chatgpt) return { kind: "chatgpt" };
  return { kind: "agent" };
}

/** Chữ nhãn theo ngôn ngữ người xem: `tr` = khoá dịch `clients…nguonTao.<khoá>` ("{name} tạo", "Agent tạo"…). */
export function clientWorkCreatorLabel(c: ClientWorkCreator, tr: (key: ClientWorkCreatorKey, values?: { name: string }) => string): string {
  return c.kind === "person" ? tr("person", { name: c.name }) : tr(c.kind);
}

/** Dòng task_activity dùng cho nguồn tạo (field reporterId / createdVia / viaClaude), mỗi việc + field đã xếp sớm → muộn. */
export interface ClientWorkCreationLog {
  workItemId: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
}

/** Số dòng "thao tác qua Claude" sớm nhất xét để tìm dòng tạo việc — như loadCreationSource (work-item-source.ts). */
export const CREATION_CONNECTOR_LOGS_SCANNED = 3;

/** Dữ kiện nguồn tạo của 1 việc, gộp từ log đọc chung cho cả danh sách (thay cho 4 truy vấn / việc của loadCreationSource). */
export interface ClientWorkCreationFacts {
  createdAt: Date;
  /** creatorIdOf: người báo cáo cũ của lần đổi sớm nhất, chưa đổi → người báo cáo hiện tại. */
  creatorId: string | null;
  createdVia: string | null;
  legacyConnectorCreate: boolean;
}

/** Gộp log theo từng việc (đúng luật loadCreationSource): dòng reporterId / createdVia sớm nhất, 3 dòng viaClaude sớm nhất. */
export function clientWorkCreationFacts(
  items: readonly { id: string; reporterId: string | null; createdAt: Date }[],
  logs: readonly ClientWorkCreationLog[],
): Map<string, ClientWorkCreationFacts> {
  const reporter = new Map<string, { oldValue: string | null }>();
  const via = new Map<string, string>();
  const connector = new Map<string, (string | null)[]>();
  for (const l of logs) {
    if (l.field === "reporterId") {
      if (!reporter.has(l.workItemId)) reporter.set(l.workItemId, { oldValue: l.oldValue });
    } else if (l.field === CREATED_VIA_FIELD) {
      if (!via.has(l.workItemId)) via.set(l.workItemId, l.newValue ?? "");
    } else if (l.field === VIA_CLAUDE_FIELD) {
      const list = connector.get(l.workItemId) ?? [];
      if (list.length < CREATION_CONNECTOR_LOGS_SCANNED) list.push(l.newValue);
      connector.set(l.workItemId, list);
    }
  }
  const out = new Map<string, ClientWorkCreationFacts>();
  for (const it of items) {
    out.set(it.id, {
      createdAt: it.createdAt,
      creatorId: creatorIdOf(it.reporterId, reporter.get(it.id) ?? null),
      createdVia: via.get(it.id) ?? null,
      legacyConnectorCreate: (connector.get(it.id) ?? []).some((v) => isConnectorCreateLog(v)),
    });
  }
  return out;
}

/** Nhãn nguồn tạo của 1 việc từ dữ kiện đã gộp + người tạo (đã đọc chung; thiếu = tài khoản đã xoá → không rõ). Không có dữ kiện → null. */
export function clientWorkCreatorFromFacts(
  facts: ClientWorkCreationFacts | undefined,
  users: ReadonlyMap<string, { name: string; isBot: boolean }>,
): ClientWorkCreator | null {
  if (!facts) return null;
  return clientWorkCreatorOf(
    resolveCreationSource({
      createdAt: facts.createdAt,
      creator: facts.creatorId ? (users.get(facts.creatorId) ?? null) : null,
      createdVia: facts.createdVia,
      legacyConnectorCreate: facts.legacyConnectorCreate,
    }),
  );
}

/** Lớp đọc DB cho creatorOf (clients-work-server.ts cấp; test cấp bản giả). Mỗi hàm gọi ĐÚNG 1 lần cho cả danh sách. */
export interface ClientWorkCreatorReader {
  /** Dòng task_activity reporterId / createdVia / viaClaude (≤ CREATION_CONNECTOR_LOGS_SCANNED dòng sớm nhất mỗi việc + field), xếp sớm → muộn. */
  logs(itemIds: readonly string[]): Promise<ClientWorkCreationLog[]>;
  /** Người tạo (tên + là bot không). Tài khoản đã xoá → không trả. */
  users(userIds: readonly string[]): Promise<Map<string, { name: string; isBot: boolean }>>;
}

/**
 * Nguồn tạo của các việc đang hiện (đã lọc quyền): đọc gộp log + người tạo (2 lượt đọc cho cả danh sách — không gọi loadCreationSource từng
 * việc), rồi creatorIdOf + resolveCreationSource cho từng việc. Việc không có dữ liệu → null (không nhãn).
 */
export async function creatorOf(
  items: readonly { id: string; reporterId: string | null; createdAt: Date }[],
  reader: ClientWorkCreatorReader,
): Promise<Map<string, ClientWorkCreator | null>> {
  const out = new Map<string, ClientWorkCreator | null>();
  if (items.length === 0) return out;
  const facts = clientWorkCreationFacts(items, await reader.logs(items.map((i) => i.id)));
  const userIds = [...new Set([...facts.values()].map((f) => f.creatorId).filter((id): id is string => !!id))];
  const users = userIds.length > 0 ? await reader.users(userIds) : new Map<string, { name: string; isBot: boolean }>();
  for (const it of items) out.set(it.id, clientWorkCreatorFromFacts(facts.get(it.id), users));
  return out;
}

/** 1 việc chính của tab: dòng V3 + chip + nguồn tạo + việc con (hiện dưới việc cha). */
export interface ClientWorkEntry extends MyWorkItemEntry {
  service: ClientWorkService;
  /** null = chưa có dữ liệu nguồn tạo → không hiện nhãn. */
  creator: ClientWorkCreator | null;
  subtasks: MyWorkSubtaskEntry[];
}

export interface ClientWorkData {
  view: PlanView;
  anchor: Ymd;
  today: Ymd;
  /** Lúc tải (ISO) — mốc tính quá hạn. */
  loadedAt: string;
  /** Việc trong kỳ + việc "Chưa có ngày" (chỉ để báo số, không hiện dòng), đã cắt CLIENT_WORK_LIST_MAX. */
  entries: ClientWorkEntry[];
  matrix: ClientWorkMatrix;
  /** Có hơn CLIENT_WORK_LIST_MAX việc → chỉ hiện phần đầu (số trên thẻ / chip vẫn đủ). */
  truncated: boolean;
}

/** Giới hạn dòng hiện (như cây việc cũ). */
export const CLIENT_WORK_LIST_MAX = 1500;

// ---------- Lọc ở trình duyệt (không đổi số) ----------

/** Ô Trạng thái: Mọi trạng thái · Cần làm · Đang làm · Đang chờ · Chờ duyệt · Xong. Đang chờ theo luật thẻ, các mục khác không gồm việc Đang chờ. */
export const CLIENT_WORK_STATUS_FILTERS = ["all", "TODO", "IN_PROGRESS", "waiting", "IN_REVIEW", "DONE"] as const;
export type ClientWorkStatusFilter = (typeof CLIENT_WORK_STATUS_FILTERS)[number];
export const isClientWorkStatusFilter = (v: unknown): v is ClientWorkStatusFilter =>
  typeof v === "string" && (CLIENT_WORK_STATUS_FILTERS as readonly string[]).includes(v);

export function matchesClientWorkStatus(e: { status: WorkItemStatus; waiting?: WorkWaiting | null }, f: ClientWorkStatusFilter): boolean {
  if (f === "all") return true;
  const waiting = isV3WaitingEntry(e);
  if (f === "waiting") return waiting;
  return !waiting && e.status === f;
}

/**
 * OGS-358 → OGS-360: ?status=<trạng thái việc> (bấm dòng trạng thái ở Tiến độ công việc của Client 360) → ô Trạng thái chọn sẵn.
 * BLOCKED → Đang chờ; Cần làm / Đang làm / Chờ duyệt / Xong giữ nguyên; trống / Huỷ / lạ → Mọi trạng thái.
 */
export function clientWorkStatusFilterOf(status: string | null | undefined): ClientWorkStatusFilter {
  if (status === "BLOCKED") return "waiting";
  return status && status !== "all" && status !== "waiting" && isClientWorkStatusFilter(status) ? status : "all";
}

/** Ô tìm "Tên việc, mã task, PIC..." — không dấu. */
export function matchesClientWorkSearch(e: { title: string; key: string | null; assignee: { name: string } | null }, query: string): boolean {
  const q = normalizeSearch(query);
  if (!q) return true;
  return [e.title, e.key, e.assignee?.name].some((f) => normalizeSearch(f).includes(q));
}

export interface ClientWorkFilter {
  card: ClientWorkCard;
  chip: ClientWorkChip;
  search: string;
  status: ClientWorkStatusFilter;
}

export interface ClientWorkView<E> {
  /** Việc trong kỳ khớp lọc + ngày xếp. */
  dated: { entry: E; day: Ymd }[];
  /** Việc "Chưa có ngày" khớp lọc — không hiện ở List / Kanban / Lịch (không nằm trong số), chỉ dùng để báo "N việc chưa có ngày". */
  noDate: E[];
}

/** Áp kỳ + thẻ + chip + ô tìm + ô Trạng thái. */
export function viewClientWork<E extends ClientWorkEntry>(entries: readonly E[], f: ClientWorkFilter, range: PlanRange, today: Ymd): ClientWorkView<E> {
  const out: ClientWorkView<E> = { dated: [], noDate: [] };
  for (const e of entries) {
    if (!matchesClientWorkCard(e, f.card) || !matchesClientWorkChip(e, f.chip)) continue;
    if (!matchesClientWorkStatus(e, f.status) || !matchesClientWorkSearch(e, f.search)) continue;
    const place = clientWorkPlace(e, range, today);
    if (place?.kind === "dated") out.dated.push({ entry: e, day: place.day });
    else if (place?.kind === "noDate") out.noDate.push(e);
  }
  return out;
}

/** Có lọc ở trình duyệt (ô tìm / Trạng thái) — số dòng có thể ít hơn số thẻ. */
export const isClientWorkNarrowed = (f: Pick<ClientWorkFilter, "search" | "status">): boolean => normalizeSearch(f.search) !== "" || f.status !== "all";

// ---------- Nhóm (List) ----------

export const CLIENT_WORK_GROUP_BYS = ["pic", "brand", "none"] as const;
export type ClientWorkGroupBy = (typeof CLIENT_WORK_GROUP_BYS)[number];
export const isClientWorkGroupBy = (v: unknown): v is ClientWorkGroupBy => typeof v === "string" && (CLIENT_WORK_GROUP_BYS as readonly string[]).includes(v);

export interface ClientWorkGroup<E> {
  key: string;
  kind: ClientWorkGroupBy;
  /** Tên PIC / Nhãn; null = Chưa giao / Chưa có nhãn / Không nhóm (giao diện ghi chữ). */
  name: string | null;
  rows: E[];
  /** "x/y xong" của các dòng đang hiện. */
  done: number;
  total: number;
}

type Groupable = BlockEntry & { assignee: { id: string; name: string } | null; brand?: { id: string; name: string } | null };

/** Nhóm dòng (chỉ việc có ngày trong kỳ — đúng số trên thẻ) theo PIC / Nhãn (tên A–Z, nhóm không tên cuối) hoặc 1 nhóm. Trong nhóm: quá hạn
 *  trước, hạn gần, ưu tiên. Việc "Chưa có ngày" không vào nhóm nào. */
export function groupClientWork<E extends Groupable>(view: ClientWorkView<E>, groupBy: ClientWorkGroupBy, now: Date): ClientWorkGroup<E>[] {
  const order = compareInBlock(now);
  const make = (key: string, kind: ClientWorkGroup<E>["kind"], name: string | null, rows: E[]): ClientWorkGroup<E> => {
    const sorted = [...rows].sort(order);
    return { key, kind, name, rows: sorted, done: sorted.filter((r) => r.status === "DONE").length, total: sorted.length };
  };
  const dated = view.dated.map((d) => d.entry);
  const groups: ClientWorkGroup<E>[] = [];
  if (groupBy === "none") {
    if (dated.length > 0) groups.push(make("all", "none", null, dated));
  } else {
    const byKey = new Map<string, { name: string | null; rows: E[] }>();
    for (const e of dated) {
      const ref = groupBy === "pic" ? e.assignee : (e.brand ?? null);
      const key = ref ? `${groupBy}:${ref.id}` : `${groupBy}:none`;
      const slot = byKey.get(key) ?? { name: ref?.name ?? null, rows: [] };
      slot.rows.push(e);
      byKey.set(key, slot);
    }
    const keys = [...byKey.keys()].sort((a, b) => {
      const na = byKey.get(a)!.name;
      const nb = byKey.get(b)!.name;
      if (na === null || nb === null) return na === nb ? 0 : na === null ? 1 : -1;
      return na.localeCompare(nb, "vi", { sensitivity: "base" });
    });
    for (const key of keys) groups.push(make(key, groupBy, byKey.get(key)!.name, byKey.get(key)!.rows));
  }
  return groups;
}

// ---------- Lịch (lưới tháng .month) ----------

/** Ô của lưới Lịch: Tháng → cả tháng (T2 → CN, đủ tuần); Tuần / Ngày → tuần chứa ngày mốc. `inPeriod` = ngày thuộc kỳ đang xem. */
export function clientWorkCalendarDays(view: PlanView, anchor: Ymd): { day: Ymd; inPeriod: boolean; inMonth: boolean }[] {
  const range = planRange(view, anchor);
  const month = anchor.slice(0, 7);
  const days = view === "month" ? monthGrid(anchor) : Array.from({ length: 7 }, (_, i) => addDays(calendarWeekStart(anchor), i));
  return days.map((day) => ({ day, inPeriod: inRange(day, range), inMonth: day.slice(0, 7) === month }));
}

/** Việc theo ngày xếp (Lịch). */
export function clientWorkByDay<E>(dated: readonly { entry: E; day: Ymd }[]): Map<Ymd, E[]> {
  const map = new Map<Ymd, E[]>();
  for (const { entry, day } of dated) {
    const list = map.get(day) ?? [];
    list.push(entry);
    map.set(day, list);
  }
  return map;
}

// ---------- Lựa chọn của người xem (lưu riêng tab này) ----------

/** Cookie lưu lựa chọn của tab (máy chủ đọc để tải đúng kỳ ngay lượt đầu). Khác khoá của /calendar (ogs.myTasks.*). */
export const CLIENT_WORK_PREFS_COOKIE = "ogs_clients_work";

export interface ClientWorkPrefs {
  card: ClientWorkCard;
  chip: ClientWorkChip;
  mode: V3Mode;
  groupBy: ClientWorkGroupBy;
  view: PlanView;
}

/** Mặc định (spec mục 4): Tổng việc · Tất cả · List · nhóm PIC · kỳ Ngày như Công việc V3. */
export const DEFAULT_CLIENT_WORK_PREFS: ClientWorkPrefs = { card: "total", chip: "all", mode: "list", groupBy: "pic", view: "day" };

/** Đọc lựa chọn đã lưu (chuỗi JSON của cookie, có thể đã mã hoá URL) — giá trị lạ → mặc định. */
export function parseClientWorkPrefs(raw: string | null | undefined): ClientWorkPrefs {
  let obj: Record<string, unknown> = {};
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw.startsWith("%7B") || raw.startsWith("%7b") ? decodeURIComponent(raw) : raw);
      if (parsed && typeof parsed === "object") obj = parsed as Record<string, unknown>;
    } catch {
      obj = {};
    }
  }
  const d = DEFAULT_CLIENT_WORK_PREFS;
  return {
    card: isClientWorkCard(obj.card) ? obj.card : d.card,
    chip: isClientWorkChip(obj.chip) ? obj.chip : d.chip,
    mode: isV3Mode(obj.mode) ? obj.mode : d.mode,
    groupBy: isClientWorkGroupBy(obj.groupBy) ? obj.groupBy : d.groupBy,
    view: isPlanView(obj.view) ? obj.view : d.view,
  };
}

/** Chuỗi ghi vào cookie (mã hoá URL). */
export const serializeClientWorkPrefs = (p: ClientWorkPrefs): string => encodeURIComponent(JSON.stringify(p));

/** ?service= (link cũ / link Áp mẫu): "all" → Tất cả · mã nguồn → chip đó · "other" → Khác · thiếu / lạ → null (dùng lựa chọn đã lưu). */
export function parseClientWorkServiceParam(raw: string | string[] | null | undefined): ClientWorkChip | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (v === "all" || v === OTHER_SERVICE) return v;
  return isGrowthSource(v) ? v : null;
}

/** Ngày mốc hợp lệ hoặc hôm nay. */
export const cleanClientWorkAnchor = (raw: unknown, today: Ymd): Ymd => (isYmd(raw) ? raw : today);

// i18n-ignore — câu gốc server ném (bảng dịch: src/i18n/server-error-sources.ts)
export const CLIENT_WORK_MSG = {
  denied: "Bạn không có quyền xem tab Công việc",
  readOnly: "Bạn chỉ có quyền xem việc ở tab này, không đổi trạng thái được",
  notInScope: "Không tìm thấy việc hoặc khách trong phạm vi của bạn",
} as const;
