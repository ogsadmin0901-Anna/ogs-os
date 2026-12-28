import { isAiLabelName } from "@/lib/agent/pipeline";

// OGS-333: ô Nhãn trong khung chi tiết việc — lọc nhãn có sẵn để gắn, quyết định có cho "Tạo nhãn mới" không.
// Server vẫn kiểm lại (src/actions/labels.ts): nhãn "ai:*" không tạo / gắn / gỡ tay, tên tối đa 50 ký tự, trùng tên trong space bị chặn.

export interface LabelItem {
  id: string;
  name: string;
  color: string;
}

/** Tên nhãn tối đa — khớp createLabelSchema (src/actions/labels.ts). */
export const LABEL_NAME_MAX = 50;

/** Màu cho nhãn mới (chỉ mã hex — server chỉ nhận hex). */
export const LABEL_PRESET_COLORS = ["#3b82f6", "#22c55e", "#ef4444", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4", "#64748b"] as const;

function norm(s: string): string {
  return s.trim().toLocaleLowerCase("vi");
}

function byName(a: LabelItem, b: LabelItem): number {
  return a.name.localeCompare(b.name, "vi");
}

/** Nhãn "ai:*" là trạng thái dây chuyền AI — không gỡ tay được. */
export function canRemoveLabel(label: Pick<LabelItem, "name">): boolean {
  return !isAiLabelName(label.name);
}

/** Nhãn của space gắn được vào việc: chưa gắn, không phải "ai:*", tên chứa chữ đang gõ (không phân biệt hoa thường); xếp theo tên. */
export function pickableLabels(available: readonly LabelItem[], assigned: readonly LabelItem[], query: string): LabelItem[] {
  const q = norm(query);
  const taken = new Set(assigned.map((l) => l.id));
  return available
    .filter((l) => !taken.has(l.id) && !isAiLabelName(l.name) && (!q || norm(l.name).includes(q)))
    .sort(byName);
}

/**
 * Tên nhãn mới tạo được từ chữ đang gõ — null khi: trống, dài quá 50 ký tự, bắt đầu bằng "ai:", hoặc space đã có nhãn cùng tên
 * (không phân biệt hoa thường — khi đó người dùng chọn nhãn có sẵn).
 */
export function creatableLabelName(query: string, available: readonly LabelItem[]): string | null {
  const name = query.trim();
  if (!name || name.length > LABEL_NAME_MAX || isAiLabelName(name)) return null;
  const n = norm(name);
  if (available.some((l) => norm(l.name) === n)) return null;
  return name;
}

/** Gắn thêm 1 nhãn vào danh sách đang hiện (bỏ trùng, xếp theo tên). */
export function withLabel(list: readonly LabelItem[], label: LabelItem): LabelItem[] {
  return [...list.filter((l) => l.id !== label.id), label].sort(byName);
}

/** Bỏ 1 nhãn khỏi danh sách đang hiện. */
export function withoutLabel(list: readonly LabelItem[], labelId: string): LabelItem[] {
  return list.filter((l) => l.id !== labelId);
}
