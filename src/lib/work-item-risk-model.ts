// Cờ rủi ro của việc (EXC-1553, bản 2 EXC-1786) — luật THUẦN, có test (work-item-risk-model.test.ts).
// Người sửa được việc gắn / gỡ cờ trên Story / Task (khung chi tiết việc, cạnh Mô tả) kèm mô tả rủi ro; cờ hiện cả trên
// dòng / thẻ việc ở các màn danh sách (risk-flag-badge.tsx). Không cờ = đúng tiến độ.
// Cờ do người đặt — KHÔNG tính vào trạng thái On track / Rủi ro hệ thống tự tính (Calendar → Toàn đội, Mục tiêu).
// Cột work_item.at_risk + work_item.risk_note — SQL 2026-11-21c-work-item-at-risk.sql, 2026-11-27b-work-item-risk-note.sql.

/** Loại việc có cờ rủi ro (so tên không phân biệt hoa thường; "User Story" = Story). */
export const RISK_FLAG_TYPES = ["Story", "User Story", "Task"] as const;

/** Field lịch sử việc (task_activity) khi đổi cờ — nhãn hiện ở work-item-activity.tsx / work-item-detail-panel.tsx. */
export const RISK_FLAG_FIELD = "atRisk";
export const RISK_FLAG_FIELD_LABEL = "Cờ rủi ro";
/** Field lịch sử khi đổi mô tả rủi ro (EXC-1786) — ghi cả nội dung cũ → mới; gỡ cờ ghi nội dung cũ → trống. */
export const RISK_NOTE_FIELD = "riskNote";
export const RISK_NOTE_FIELD_LABEL = "Mô tả rủi ro";

/** Chữ trên nút (không dùng "On track / Off track" để khỏi lẫn trạng thái hệ thống tự tính). */
export const RISK_FLAG_ON_LABEL = "Có rủi ro";
export const RISK_FLAG_OFF_LABEL = "Gắn cờ rủi ro";
/** Giá trị ghi lịch sử. */
export const RISK_FLAG_HISTORY_OFF = "Không cờ";

export const RISK_FLAG_TYPE_DENIED = "Cờ rủi ro chỉ dùng cho Story / Task";

/** Mô tả rủi ro: chữ thường, tối đa 500 ký tự (sau khi cắt khoảng trắng đầu cuối) — spec EXC-1786 mục 6. */
export const RISK_NOTE_MAX = 500;
/** Việc cũ gắn cờ từ bản 1 (chưa có mô tả). */
export const RISK_NOTE_EMPTY_LABEL = "Chưa ghi mô tả rủi ro";
export const RISK_NOTE_REQUIRED = "Bạn chưa ghi rủi ro là gì — nhập mô tả rồi lưu lại";
export const RISK_NOTE_TOO_LONG = `Mô tả rủi ro dài quá ${RISK_NOTE_MAX} ký tự — rút gọn rồi lưu lại`;
export const RISK_NOTE_NOT_FLAGGED = "Việc này chưa gắn cờ rủi ro — gắn cờ trước khi ghi mô tả";

/** Loại việc này có nút cờ rủi ro không (không có loại → không). */
export function usesRiskFlag(typeName: string | null | undefined): boolean {
  const name = typeName?.trim().toLowerCase();
  if (!name) return false;
  return RISK_FLAG_TYPES.some((t) => t.toLowerCase() === name);
}

/** Màn danh sách có hiện cờ cho việc này không: chỉ Story / Task đang có cờ (đổi sang Bug → cờ còn trong dữ liệu nhưng ẩn). */
export function showsRiskFlag(typeName: string | null | undefined, atRisk: boolean | null | undefined): boolean {
  return atRisk === true && usesRiskFlag(typeName);
}

/** Giá trị ghi lịch sử việc cho 1 trạng thái cờ. */
export function riskFlagHistoryValue(atRisk: boolean): string {
  return atRisk ? RISK_FLAG_ON_LABEL : RISK_FLAG_HISTORY_OFF;
}

/** Số ký tự tính theo luật 500 (sau khi cắt khoảng trắng đầu cuối) — ô nhập dùng để đếm "/500". */
export function riskNoteLength(note: string | null | undefined): number {
  return (note ?? "").trim().length;
}

/** Mô tả có lưu được không (client khoá nút "Lưu"; server kiểm lại bằng riskFlagPatch). */
export function isValidRiskNote(note: string | null | undefined): boolean {
  const n = riskNoteLength(note);
  return n >= 1 && n <= RISK_NOTE_MAX;
}

export type RiskFlagWrite = { atRisk: boolean; riskNote: string | null };
export type RiskFlagPatchResult = { ok: true; data: RiskFlagWrite | null } | { ok: false; error: string };

/**
 * Bản sửa cờ → giá trị ghi DB (null = patch không đụng cờ). Luật (spec mục 6):
 * - atRisk = true → riskNote bắt buộc, cắt khoảng trắng, 1–500 ký tự.
 * - atRisk = false → riskNote = null (lịch sử vẫn giữ nội dung cũ).
 * - Chỉ gửi riskNote (sửa mô tả) → việc phải đang có cờ; luật như gắn cờ.
 */
export function riskFlagPatch(
  current: { atRisk: boolean },
  patch: { atRisk?: boolean; riskNote?: string | null },
): RiskFlagPatchResult {
  if (patch.atRisk === undefined && patch.riskNote === undefined) return { ok: true, data: null };
  if (patch.atRisk === false) return { ok: true, data: { atRisk: false, riskNote: null } };
  if (patch.atRisk === undefined && !current.atRisk) return { ok: false, error: RISK_NOTE_NOT_FLAGGED };
  const note = (patch.riskNote ?? "").trim();
  if (!note) return { ok: false, error: RISK_NOTE_REQUIRED };
  if (note.length > RISK_NOTE_MAX) return { ok: false, error: RISK_NOTE_TOO_LONG };
  return { ok: true, data: { atRisk: true, riskNote: note } };
}

/** Cờ của 1 việc vừa lưu trong khung chi tiết (EXC-1885) — danh sách đang mở (Calendar) vá tại chỗ, không tải lại. */
export type RiskFlagChange = { workItemId: string; atRisk: boolean; riskNote: string | null };

/** Dòng danh sách có thể mang cờ: subtask (kind = "subtask") không có cờ riêng → không bị vá theo id việc. */
export interface RiskFlagRow {
  kind?: string;
  id: string;
  atRisk?: boolean;
  riskNote?: string | null;
}

/** Vá cờ cho đúng dòng của việc vừa đổi; không dòng nào khớp → trả lại chính mảng cũ (React không vẽ lại). */
export function withRiskFlagChange<T extends RiskFlagRow>(rows: readonly T[], change: RiskFlagChange): readonly T[] {
  let touched = false;
  const next = rows.map((row) => {
    if (row.kind === "subtask" || row.id !== change.workItemId) return row;
    touched = true;
    return { ...row, atRisk: change.atRisk, riskNote: change.atRisk ? change.riskNote : null };
  });
  return touched ? next : rows;
}
