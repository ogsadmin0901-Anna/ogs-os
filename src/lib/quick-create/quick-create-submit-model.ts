// OGS-327: bấm Tạo ở hộp Tạo việc không bao giờ im lặng. Nút Tạo bấm được cả khi form chưa đủ; bấm vào → tìm các ô sai (theo thứ tự
// trên màn, trên → dưới), báo đỏ dưới từng ô và cuộn tới ô sai đầu tiên. Ô Nhãn còn tên gõ dở chưa Lưu → tự lưu nhãn rồi tạo việc.

import type { TaskTargetDraft } from "@/lib/tasks/task-area-model";

/** Ô của hộp Tạo việc có thể chặn bấm Tạo — đúng thứ tự trên màn. */
export type QuickCreateField = "area" | "space" | "type" | "customer" | "brand" | "title" | "private" | "recurrence" | "extra" | "waiting";

export interface QuickCreateSubmitCheck {
  target: TaskTargetDraft;
  /** Space có nhiều loại việc → bắt chọn loại. */
  needsType: boolean;
  typeId: string;
  title: string;
  /** Việc Riêng tư mà người làm là người khác. */
  privateBlocked: boolean;
  /** Khối Lặp lại bật mà chưa đủ (thiếu thứ / ngày kết thúc / số lần…). */
  recurrenceBlocked: boolean;
  /** Trạng thái Bị chặn mà chưa nhập lý do. */
  extraBlocked: boolean;
  /** Khối Đang chờ nhập quá dài. */
  waitingInvalid: boolean;
}

/**
 * Các ô đang sai (thứ tự trên màn). Khớp luật máy chủ (targetDraftProblem): Không gian → Nơi lưu → (Clients) Khách. OGS-354: Nhãn và Dự
 * án KHÔNG bắt buộc (việc Clients chỉ cần Khách hàng). Ô "brand" chỉ còn dùng để báo lỗi lưu nhãn gõ dở.
 */
export function quickCreateProblems(c: QuickCreateSubmitCheck): QuickCreateField[] {
  const out: QuickCreateField[] = [];
  const t = c.target;
  if (!t.area) out.push("area");
  else if (!t.spaceId) out.push("space");
  if (c.needsType && !c.typeId) out.push("type");
  if (t.area === "CLIENTS" && t.spaceId && !t.customerId) out.push("customer");
  if (!c.title.trim()) out.push("title");
  if (c.privateBlocked) out.push("private");
  if (c.recurrenceBlocked) out.push("recurrence");
  if (c.extraBlocked) out.push("extra");
  if (c.waitingInvalid) out.push("waiting");
  return out;
}

/**
 * Ô chặn bấm Tạo (null = gửi được). `pendingBrandName` = tên nhãn đang gõ dở trong ô Nhãn: có chữ → ô Nhãn không chặn (bấm Tạo sẽ tự lưu
 * nhãn đó trước khi tạo việc).
 */
export function quickCreateBlockingField(problems: readonly QuickCreateField[], pendingBrandName: string): QuickCreateField | null {
  const pending = !!pendingBrandName.trim();
  return problems.find((f) => !(f === "brand" && pending)) ?? null;
}

/** Bấm Tạo có phải tự lưu nhãn gõ dở trước không (chỉ việc ở Không gian Khách hàng, đã chọn khách). */
export function shouldAutoSaveBrand(target: TaskTargetDraft, pendingBrandName: string): boolean {
  return target.area === "CLIENTS" && !!target.customerId && !!pendingBrandName.trim();
}

/** Các ô Khách hàng gửi lên server action (Khách / Nhãn / Dịch vụ / Dự án của khách). */
export interface QuickCreateClientsInput {
  customerId?: string;
  brandId?: string;
  serviceId?: string;
  projectId?: string;
}

/**
 * OGS-354: dữ liệu Khách hàng gửi khi bấm Tạo. Chỉ việc ở Không gian Khách hàng mới gửi; ô để trống (vd Nhãn chọn "Không chọn nhãn" = "")
 * → không gửi (undefined), vì schema của server action chặn chuỗi rỗng. `brandId` = nhãn đã chọn hoặc nhãn vừa tự lưu từ tên gõ dở.
 */
export function quickCreateClientsInput(target: TaskTargetDraft, brandId: string): QuickCreateClientsInput {
  if (target.area !== "CLIENTS") return {};
  return {
    customerId: target.customerId || undefined,
    brandId: brandId || undefined,
    serviceId: target.serviceId || undefined,
    projectId: target.projectId || undefined,
  };
}
