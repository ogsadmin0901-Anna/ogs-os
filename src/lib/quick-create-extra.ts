import { z } from "zod";
import { fromVnLocalInput } from "@/lib/vn-datetime-input";
import { duePatchOf } from "@/lib/work-item-deadline-model";

// Mục "Thêm thông tin" khi tạo việc (OGS-35, OGS-84) — phần THUẦN dùng chung cho hộp Tạo nhanh, ô tạo nhanh ở Backlog và ở dự án.
// Test: quick-create-extra.test.ts. Giao diện: components/quick-create/quick-create-extra-fields.tsx.

export interface QuickCreateExtra {
  status: string;
  priority: string;
  deadline: string;
  /** OGS-354 — giờ hạn "HH:mm" (GMT+7, tuỳ chọn; chỉ dùng khi có ngày hạn). Trống = hạn chỉ có ngày. */
  deadlineTime: string;
  estimate: string;
  collaboratorIds: string[];
  /** Freelancer làm Người phối hợp (OGS-145) — id trong danh bạ. */
  freelancerIds: string[];
  reviewerId: string;
  inputLinks: string[];
  resultLinks: string[];
  blockedReason: string;
  remindUserIds: string[];
  /** "YYYY-MM-DDTHH:mm" giờ VN. */
  remindAt: string;
}

export const EMPTY_QUICK_CREATE_EXTRA: QuickCreateExtra = {
  status: "TODO", priority: "MEDIUM", deadline: "", deadlineTime: "", estimate: "", collaboratorIds: [], freelancerIds: [], reviewerId: "",
  inputLinks: [], resultLinks: [], blockedReason: "", remindUserIds: [], remindAt: "",
};

/** Bị chặn mà chưa nhập lý do → chưa cho bấm Tạo. */
export function quickCreateExtraBlocked(extra: QuickCreateExtra): boolean {
  return extra.status === "BLOCKED" && !extra.blockedReason.trim();
}

/**
 * OGS-354 — ô Hạn + ô Giờ → trường gửi lên: có giờ → `deadline` + `deadlineAt` ("…T14:00:00+07:00", duePatchOf); giờ trống → chỉ
 * `deadline` (như trước); chưa có ngày → không gửi gì (giờ bỏ qua).
 */
export function quickCreateDeadlineInput(date: string, time: string): { deadline?: string; deadlineAt?: string } {
  if (!date.trim()) return {};
  const patch = duePatchOf({ date, time });
  if (!patch) return { deadline: date.trim() };
  return { ...(patch.deadline ? { deadline: patch.deadline } : {}), ...(patch.deadlineAt ? { deadlineAt: patch.deadlineAt } : {}) };
}

/** Trường gửi lên createWorkItem (bỏ ô trống). `withDeadline = false` khi form đã có ô Hạn riêng. */
export interface QuickCreateExtraInput {
  status: string;
  priority: string;
  deadline?: string;
  estimate?: number;
  collaboratorIds?: string[];
  freelancerIds?: string[];
  reviewerId?: string;
  inputLinks?: string[];
  resultLinks?: string[];
  blockedReason?: string;
  remindUserIds?: string[];
  remindAt?: string;
}

export function quickCreateExtraInput(extra: QuickCreateExtra, { withDeadline = true }: { withDeadline?: boolean } = {}): QuickCreateExtraInput {
  return {
    status: extra.status,
    priority: extra.priority,
    deadline: withDeadline && extra.deadline ? extra.deadline : undefined,
    estimate: extra.estimate.trim() ? Number(extra.estimate) : undefined,
    collaboratorIds: extra.collaboratorIds.length ? extra.collaboratorIds : undefined,
    freelancerIds: extra.freelancerIds.length ? extra.freelancerIds : undefined,
    reviewerId: extra.reviewerId || undefined,
    inputLinks: extra.inputLinks.length ? extra.inputLinks : undefined,
    resultLinks: extra.resultLinks.length ? extra.resultLinks : undefined,
    blockedReason: extra.status === "BLOCKED" ? extra.blockedReason.trim() : undefined,
    remindUserIds: extra.remindUserIds.length ? extra.remindUserIds : undefined,
    remindAt: extra.remindAt ? (fromVnLocalInput(extra.remindAt) ?? undefined) : undefined,
  };
}

/**
 * Kiểm dạng (giới hạn độ dài) của mục "Thêm thông tin" ở server action. Giá trị (trạng thái + điều kiện PIC / lý do, link http(s),
 * người là thành viên space) do createWorkItem kiểm.
 */
export const quickCreateExtraShape = {
  status: z.string().max(20).optional(),
  priority: z.string().max(20).optional(),
  estimate: z.number().optional(),
  collaboratorIds: z.array(z.string().max(64)).max(60).optional(),
  freelancerIds: z.array(z.string().max(64)).max(60).optional(),
  reviewerId: z.string().min(1).max(64).optional(),
  inputLinks: z.array(z.string().max(2000)).max(40).optional(),
  resultLinks: z.array(z.string().max(2000)).max(40).optional(),
  blockedReason: z.string().max(2000).optional(),
  remindUserIds: z.array(z.string().max(64)).max(60).optional(),
  remindAt: z.string().max(40).optional(),
};
