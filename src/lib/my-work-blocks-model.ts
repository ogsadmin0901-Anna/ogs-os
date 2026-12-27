import type { PlanStatus } from "@/lib/my-work-plan-model";
import { isClosedStatus } from "@/lib/work-item-status";

// OGS-315 — thu gọn việc xong trong mỗi khối của màn Việc của tôi (máy tính, chế độ Ngày). THUẦN (test: my-work-blocks-model.test.ts).
//  - Chỉ ở ô "Tất cả": việc mở giữ thứ tự sẵn có (luật xếp của khối) và nằm trên; việc đã đóng (Hoàn thành / Đã hủy) gom vào dòng
//    "Đã xong (N)" cuối khối, gập sẵn. Không ẩn hẳn — mở dòng đó là thấy đủ N việc.
//  - Ô khác (Chưa xong, Quá hạn, Hoàn thành, Đã hủy, Đã lưu trữ): không gom — ô Hoàn thành / Đã hủy hiện thẳng việc đã đóng.

export interface OpenDoneSplit<E> {
  open: E[];
  done: E[];
}

/** Tách việc mở / việc xong (giữ thứ tự trong mỗi phần). Ô trạng thái khác "Tất cả" → không gom (done rỗng). */
export function splitOpenDone<E extends { status: string }>(entries: readonly E[], status: PlanStatus): OpenDoneSplit<E> {
  if (status !== "all") return { open: [...entries], done: [] };
  const open: E[] = [];
  const done: E[] = [];
  for (const e of entries) (isClosedStatus(e.status) ? done : open).push(e);
  return { open, done };
}

// ---------- Khối "Thông báo mới" (cột phải) ----------
//  - Hiện tối đa NOTICE_PREVIEW_LIMIT dòng; còn nữa → nút "Xem thêm (N)" mở hết tại chỗ. Không có thông báo chưa đọc → khối gập sẵn.

export const NOTICE_PREVIEW_LIMIT = 3;

/** Dòng thông báo đang hiện + số còn ẩn. */
export function noticePreview<N>(notices: readonly N[], expanded: boolean, limit = NOTICE_PREVIEW_LIMIT): { shown: N[]; hidden: number } {
  if (expanded || notices.length <= limit) return { shown: [...notices], hidden: 0 };
  return { shown: notices.slice(0, limit), hidden: notices.length - limit };
}

/** Khối thông báo mở sẵn khi có thông báo chưa đọc (lỗi tải → mở để thấy câu báo lỗi). */
export function noticesOpenByDefault(notices: readonly unknown[] | null): boolean {
  return notices === null || notices.length > 0;
}
