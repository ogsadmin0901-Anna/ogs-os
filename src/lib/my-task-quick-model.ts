import { addDays, type Ymd } from "@/lib/calendar-time";
import { duePatchOf, type DuePatch } from "@/lib/work-item-deadline-model";
import { workspaceFor, type WorkAreaValue } from "@/lib/tasks/task-area-model";
import { CLIENT_KEY, OS_SPACE_KEY, canonicalSpaceKey, customerIdOfKey, clientSpaceKey, type PlanSpaceKey } from "@/lib/my-work-space-model";

// OGS-189 — thao tác nhanh trên màn Việc của tôi: ô tick, tấm ⋯ (sửa nhanh + "Dời sang ngày mai"), form "Việc mới". Luật THUẦN dùng
// chung server (src/actions/my-task-quick.ts) và client (src/components/my-tasks/my-task-quick-*.tsx). Test: my-task-quick-model.test.ts.
//  - Ô tick: chưa xong → Hoàn thành (luồng nút Hoàn thành 1 chạm OGS-136); Hoàn thành → bỏ tick = Cần làm. Chờ duyệt khoá với mọi người
//    (OGS-172: CEO / Admin chốt ở chi tiết việc); Đã hủy khoá. Quyền = quyền nút Hoàn thành (người làm / người phụ trách / Admin).
//  - Dời sang ngày mai: hạn mới = ngày muộn hơn giữa hạn cũ và hôm nay (giờ VN) + 1 ngày; hạn có giờ giữ giờ.
//  - Form Việc mới: Không gian chỉ của vai trò (getTaskCreateSetup — OGS-171); Clients không lưu ở form nhanh (cần Khách + Nhãn) → mở
//    form đầy đủ. Mặc định: Không gian của nhóm (spaceKeyOf) → Không gian đang lọc → Nội bộ đầu tiên.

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

// ---------- Form Việc mới ----------

/** Không gian người tạo được chọn (getTaskCreateSetup rút gọn). */
export interface QuickSetupArea {
  area: WorkAreaValue;
  spaces: readonly { id: string; name: string; key: string }[];
}

/**
 * 1 lựa chọn ô Không gian của form nhanh. `value`: "space:<id>" (Nội bộ / Finance / People có space) · "area:<AREA>" (Không gian được
 * phép nhưng chưa có space — lưu để máy chủ báo "Chưa có nơi lưu…") · "client" / "client:<id khách>" (cần form đầy đủ).
 */
export interface QuickSpaceOption {
  value: string;
  area: WorkAreaValue;
  spaceId: string | null;
  /** Khoá Không gian của màn (business / ai_os / finance_legal / people / client / client:<id>). */
  spaceKey: PlanSpaceKey;
  /** Tên space thật (hiện kèm khi 1 Không gian có nhiều space). */
  spaceName: string | null;
  /** Khách (lựa chọn khách cụ thể). */
  customer: { id: string; name: string } | null;
  /** Không gian khách: không lưu ở form nhanh (cần Khách + Nhãn). */
  needsFullForm: boolean;
}

/**
 * Lựa chọn ô Không gian theo thứ tự Nội bộ → Finance → People → Clients. `customers`: khách nên có sẵn lựa chọn riêng (nhóm khách bấm +,
 * ô lọc đang chọn 1 khách) — chỉ khi vai trò được tạo việc Clients.
 */
export function quickSpaceOptions(areas: readonly QuickSetupArea[], customers: readonly { id: string; name: string }[] = []): QuickSpaceOption[] {
  const order: WorkAreaValue[] = ["INTERNAL", "FINANCE", "PEOPLE", "CLIENTS"];
  const options: QuickSpaceOption[] = [];
  for (const area of order) {
    const row = areas.find((a) => a.area === area);
    if (!row) continue;
    if (area === "CLIENTS") {
      const seen = new Set<string>();
      for (const c of customers) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        options.push({ value: clientSpaceKey(c.id), area, spaceId: null, spaceKey: clientSpaceKey(c.id), spaceName: null, customer: { id: c.id, name: c.name }, needsFullForm: true });
      }
      options.push({ value: CLIENT_KEY, area, spaceId: null, spaceKey: CLIENT_KEY, spaceName: null, customer: null, needsFullForm: true });
      continue;
    }
    if (row.spaces.length === 0) {
      const spaceKey = area === "FINANCE" ? "finance_legal" : area === "PEOPLE" ? "people" : OS_SPACE_KEY;
      options.push({ value: `area:${area}`, area, spaceId: null, spaceKey, spaceName: null, customer: null, needsFullForm: false });
      continue;
    }
    const many = row.spaces.length > 1;
    // Nội bộ: AI OS (space OGS) trước, rồi các space Kinh doanh.
    const spaces = area === "INTERNAL" ? [...row.spaces].sort((a, b) => rankInternal(a.key) - rankInternal(b.key)) : row.spaces;
    for (const s of spaces) {
      const spaceKey = area === "INTERNAL" ? workspaceFor("INTERNAL", { spaceKey: s.key }) : area === "FINANCE" ? "finance_legal" : "people";
      const sameKey = spaces.filter((x) => (area === "INTERNAL" ? workspaceFor("INTERNAL", { spaceKey: x.key }) : spaceKey) === spaceKey).length;
      options.push({
        value: `space:${s.id}`,
        area,
        spaceId: s.id,
        spaceKey,
        spaceName: many && sameKey > 1 ? s.name : null,
        customer: null,
        needsFullForm: false,
      });
    }
  }
  return options;
}

const rankInternal = (key: string) => (workspaceFor("INTERNAL", { spaceKey: key }) === "ai_os" ? 0 : 1);

/** Gợi ý mặc định: Không gian của nhóm (+ space của việc trong nhóm) → Không gian đang lọc. */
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
  if (customerIdOfKey(key)) return options.find((o) => o.value === key) ?? options.find((o) => o.value === CLIENT_KEY) ?? null;
  const same = options.filter((o) => canonicalSpaceKey(o.spaceKey) === key);
  return (spaceId ? same.find((o) => o.spaceId === spaceId) : undefined) ?? same[0] ?? null;
}

/** Lựa chọn mặc định của ô Không gian ("" khi không có lựa chọn nào). */
export function defaultQuickSpaceValue(options: readonly QuickSpaceOption[], hint: QuickSpaceHint = {}): string {
  const picked =
    matchKey(options, hint.groupKey, hint.spaceId) ??
    matchKey(options, hint.selectedKey) ??
    options.find((o) => o.spaceKey === OS_SPACE_KEY && !o.needsFullForm) ??
    options.find((o) => !o.needsFullForm) ??
    options[0];
  return picked?.value ?? "";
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
  clientsNeedFullForm: "Việc của khách cần chọn Khách và Nhãn — bấm “Mở form đầy đủ” để tạo",
  reopenOnlyDone: "Chỉ bỏ đánh dấu được việc đang Hoàn thành — tải lại trang",
} as const;
