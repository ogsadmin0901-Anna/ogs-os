// Ô "Người phụ trách" (managerId) của việc (US / Task / Bug) và subtask — luật THUẦN, có test (work-item-manager-model.test.ts).
// docs/superpowers/specs/2026-11-17-work-item-manager-design.md. Server: src/lib/work-item-manager.ts.
//
// Người phụ trách = 1 người THẬT (không bot) chịu trách nhiệm việc: duyệt spec, trả lời agent, nhận "Cần người", nhận lại việc,
// duyệt code. Không bắt buộc. Epic / Deal không dùng ô này.

import { isSystemUsername } from "@/lib/system-users";

/** Người trong luật: id + KHÔNG phải người thật (bot có agent_token, hoặc tài khoản hệ thống — admin / role SYSTEM). */
export interface ManagerPerson {
  id: string;
  isBot: boolean;
}

/** Tài khoản hệ thống (username trong SYSTEM_USERNAMES, hoặc role SYSTEM) — không làm người phụ trách. */
export function isSystemAccount(user: { role: string; username: string }): boolean {
  return user.role === "SYSTEM" || isSystemUsername(user.username);
}

/** Loại việc không có ô Người phụ trách. */
export const MANAGER_EXCLUDED_TYPES = ["Epic", "Deal"] as const;

export const MANAGER_LABEL = "Người phụ trách";
export const MANAGER_BOT_DENIED = "Người phụ trách phải là người thật — không chọn bot / agent";
export const MANAGER_LOCKED_DENIED = "Người phụ trách đã bị khoá tài khoản — chọn người khác";
export const MANAGER_SYSTEM_DENIED = "Người phụ trách phải là nhân viên — không chọn tài khoản hệ thống";

/** Loại việc này có ô Người phụ trách không (không có loại → có). */
export function usesManager(typeName: string | null | undefined): boolean {
  if (!typeName) return true;
  const name = typeName.trim().toLowerCase();
  return !MANAGER_EXCLUDED_TYPES.some((t) => t.toLowerCase() === name);
}

const isHuman = (p: ManagerPerson | null | undefined): p is ManagerPerson => !!p && !p.isBot;

/** Người đầu tiên là người thật trong danh sách (bỏ null / bot). */
export function firstHuman(candidates: readonly (ManagerPerson | null | undefined)[]): string | null {
  return candidates.find(isHuman)?.id ?? null;
}

/**
 * Mặc định khi NGƯỜI tạo việc / subtask: PIC là người → PIC; PIC là bot hoặc trống → chính người tạo.
 */
export function defaultManagerByHuman(creatorId: string, assignee: ManagerPerson | null): string {
  return isHuman(assignee) ? assignee.id : creatorId;
}

export interface CreateManagerFacts {
  /** Giá trị gửi kèm form / body: undefined = không gửi (tự điền), null = để trống có chủ đích, chuỗi = đã kiểm ở server. */
  explicit: string | null | undefined;
  creator: ManagerPerson;
  assignee: ManagerPerson | null;
  /**
   * Bot tạo việc: thứ tự người thử (PIC dự án → người phụ trách việc cha → người đã giao việc cha). Bỏ bot / null. Người tạo việc
   * là người → bỏ qua danh sách này.
   */
  botFallbacks: readonly (ManagerPerson | null | undefined)[];
}

/** Người phụ trách lúc tạo: giá trị gửi kèm luôn thắng; không gửi → người tạo (luật người) / danh sách dự phòng (bot tạo). */
export function managerOnCreate(f: CreateManagerFacts): string | null {
  if (f.explicit !== undefined) return f.explicit;
  if (f.creator.isBot) return firstHuman(f.botFallbacks);
  return defaultManagerByHuman(f.creator.id, f.assignee);
}

export interface AssigneeChangeFacts {
  /** Người phụ trách hiện tại (trước khi sửa). */
  currentManagerId: string | null;
  /** Bản sửa có gửi managerId không (gửi → giá trị đó thắng, không tự điền). */
  managerInPatch: boolean;
  /** PIC cũ / mới. */
  previousAssigneeId: string | null;
  nextAssignee: ManagerPerson | null;
  /** Người sửa. */
  actor: ManagerPerson;
}

/**
 * Tự điền khi NGƯỜI đổi PIC (chỉ khi ô đang trống, không ghi đè): PIC mới là người → PIC mới; PIC mới là bot → người đổi.
 * Bỏ giao (PIC mới trống), PIC không đổi, bot sửa, hoặc bản sửa có gửi managerId → undefined (không tự điền).
 */
export function managerOnAssigneeChange(f: AssigneeChangeFacts): string | undefined {
  if (f.managerInPatch || f.currentManagerId !== null || f.actor.isBot) return undefined;
  if (!f.nextAssignee || f.nextAssignee.id === f.previousAssigneeId) return undefined;
  return defaultManagerByHuman(f.actor.id, f.nextAssignee);
}

/** Lỗi khi chọn người phụ trách (người đã qua kiểm thành viên space): bot / tài khoản hệ thống / khoá → câu báo; hợp lệ → null. */
export function managerProblem(user: { isBot: boolean; isSystem?: boolean; locked: boolean }): string | null {
  if (user.isBot) return MANAGER_BOT_DENIED;
  if (user.isSystem) return MANAGER_SYSTEM_DENIED;
  if (user.locked) return MANAGER_LOCKED_DENIED;
  return null;
}

/** Người phụ trách hiệu lực của subtask: của chính subtask, trống thì của việc cha (id hoặc bản ghi người). */
export function effectiveManager<T>(own: T | null | undefined, parent: T | null | undefined): T | null {
  return own ?? parent ?? null;
}
