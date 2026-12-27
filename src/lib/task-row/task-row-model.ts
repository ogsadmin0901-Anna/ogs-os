import type { Priority, WorkItemStatus } from "@prisma/client";
import type { Ymd } from "@/lib/calendar-time";
import type { WorkWaiting } from "@/lib/work-waiting-model";

// OGS-306 — dòng việc dùng chung (kiểu Việc của tôi trên điện thoại — OGS-278) cho Việc của tôi và các danh sách việc nhỏ của trang Khách hàng
// (Danh mục việc, Vận hành thương mại), trang Nhãn (Việc trước hợp đồng, Việc triển khai trước ký), tab Việc của dự án khách. THUẦN (client +
// server), test: task-row-model.test.ts. Giao diện: src/components/task-row/. Cờ quyền xoá / lưu trữ: task-row-server.ts.
//  - Lưu trữ RIÊNG TỪNG NGƯỜI (OGS-270, bảng work_item_archive): mặc định ẩn việc đã lưu trữ; công tắc "Hiện việc đã lưu trữ" hiện lại.
//  - Xoá: chỉ hiện khi `canDelete` (cùng luật màn Việc của tôi — my-work-archive-model.ts showDeleteButton); máy chủ vẫn kiểm lại.

/** 1 dòng việc / việc con đủ để vẽ dòng chung + tick + trượt trái + hộp sửa nhanh. */
export interface TaskRowItem {
  kind: "item" | "subtask";
  /** Id việc (kind = item) hoặc việc con (kind = subtask). */
  id: string;
  /** Việc mở khi bấm dòng / "Mở chi tiết" (việc con → việc cha). */
  workItemId: string;
  /** Space của việc (việc con: của việc cha) — "" khi không rõ. */
  spaceId: string;
  /** Mã việc (vd TASK-0123, OGS-12.1) — null / "" = chưa có. */
  key: string | null;
  title: string;
  status: WorkItemStatus;
  priority: Priority;
  /** Hạn "YYYY-MM-DD" (giờ VN) — null = chưa có hạn. */
  deadline: Ymd | null;
  /** Giờ hạn "HH:mm" (GMT+7) — null = chỉ ngày. */
  deadlineTime: string | null;
  /** `deadline` là hạn của việc cha (việc con chưa đặt hạn riêng). */
  deadlineFromParent: boolean;
  /** Dòng phụ nhỏ mờ (trang Khách: Nhãn; trang Nhãn / Dự án: PIC). null = không hiện. */
  subtitle: string | null;
  /** Tên loại việc (Task / Story / Bug…) — chọn trang mở chi tiết. null = không rõ. */
  typeName: string | null;
  /** Người xem đã lưu trữ việc này (riêng từng người). */
  archived: boolean;
  /** Hiện thao tác Xoá. */
  canDelete: boolean;
  /** OGS-312: số lần hệ thống tự dời Ngày làm — nhãn "dời N lần" khi ≥ 1. Thiếu = 0 (không nhãn). */
  rolloverCount?: number;
  /** OGS-311: "Đang chờ" (nhãn "Chờ: tên · dd/mm", "Follow-up"). Thiếu = danh sách không tải trạng thái chờ (không hiện nhãn, không sửa). */
  waiting?: WorkWaiting | null;
}

/** Khoá ổn định của 1 dòng (việc và việc con có thể trùng id ở 2 bảng khác nhau). */
export const taskRowKey = (row: Pick<TaskRowItem, "kind" | "id">): string => `${row.kind}:${row.id}`;

/** Thay đổi vừa bấm tại chỗ (chờ máy chủ tải lại): trạng thái mới, lưu trữ / bỏ lưu trữ, đã xoá. */
export interface TaskRowOverrides {
  status: ReadonlyMap<string, WorkItemStatus>;
  archived: ReadonlyMap<string, boolean>;
  removed: ReadonlySet<string>;
}

export const NO_TASK_ROW_OVERRIDES: TaskRowOverrides = { status: new Map(), archived: new Map(), removed: new Set() };

/** Dòng sau khi áp thay đổi tại chỗ (giữ nguyên đối tượng khi không đổi gì). */
export function withTaskRowOverrides<T extends TaskRowItem>(row: T, o: TaskRowOverrides): T {
  const key = taskRowKey(row);
  const status = o.status.get(key);
  const archived = o.archived.get(key);
  const statusChanged = status !== undefined && status !== row.status;
  const archivedChanged = archived !== undefined && archived !== row.archived;
  if (!statusChanged && !archivedChanged) return row;
  return { ...row, ...(statusChanged ? { status } : {}), ...(archivedChanged ? { archived } : {}) };
}

/** Dòng có hiện không: đã xoá → ẩn; đã lưu trữ → chỉ hiện khi bật "Hiện việc đã lưu trữ". */
export function taskRowShown(row: TaskRowItem, o: TaskRowOverrides, showArchived: boolean): boolean {
  const key = taskRowKey(row);
  if (o.removed.has(key)) return false;
  const archived = o.archived.get(key) ?? row.archived;
  return showArchived || !archived;
}
