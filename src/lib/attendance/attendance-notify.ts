import "server-only";
import { db } from "@/lib/db";
import { createNotifications, type NotificationInput } from "@/lib/notify";
import { roleLevelUserIds } from "@/lib/attendance/attendance-people-server";

// OGS-423 — thông báo của phiếu OT / đề nghị chỉnh công (cơ chế thông báo sẵn có — createNotifications, nhóm "approve" luôn bật):
//  - Phiếu tới lượt ai → báo người đó: cấp Manager = quản lý trực tiếp theo hồ sơ; cấp HR / CEO = người giữ cấp đó theo vai.
//  - Duyệt xong (bước cuối) / từ chối (trả sửa) → báo người gửi, kèm lý do.
// Không bao giờ làm hỏng việc chính: lỗi chỉ ghi log. Không báo chính người bấm.

export type AttendanceTicketKind = "ot" | "correction";

export const ATTENDANCE_APPROVE_LINK = "/attendance?tab=ot-approve";
export const ATTENDANCE_MINE_LINK = "/attendance";
export const OT_MINE_LINK = "/attendance?tab=my-ot";

export const ATTENDANCE_NOTICE_TYPE = {
  request: "attendance_approval_request",
  result: "attendance_approval_result",
} as const;

// i18n-ignore — nội dung thông báo lưu DB
const NOTICE = {
  otRequest: (who: string, title: string) => ({ title: `Chờ bạn duyệt phiếu OT: ${title}`, message: `${who} — phiếu OT ${title} đang chờ bạn duyệt.` }),
  corrRequest: (who: string, title: string) => ({
    title: `Chờ bạn duyệt đề nghị chỉnh công: ${title}`,
    message: `${who} — đề nghị chỉnh công ngày ${title} đang chờ bạn duyệt.`,
  }),
  otApproved: (title: string) => ({ title: `Phiếu OT đã được duyệt: ${title}`, message: `Phiếu OT ${title} đã qua đủ 3 cấp duyệt.` }),
  otReturned: (title: string, actor: string, reason: string) => ({
    title: `Phiếu OT bị trả sửa: ${title}`,
    message: `${actor} trả sửa phiếu OT ${title}. Lý do: ${reason}`,
  }),
  corrApproved: (title: string) => ({
    title: `Đề nghị chỉnh công đã được duyệt: ${title}`,
    message: `Đề nghị chỉnh công ngày ${title} đã được duyệt, giờ chấm công đã cập nhật.`,
  }),
  corrRejected: (title: string, actor: string, reason: string) => ({
    title: `Đề nghị chỉnh công bị từ chối: ${title}`,
    message: `${actor} từ chối đề nghị chỉnh công ngày ${title}. Lý do: ${reason}`,
  }),
} as const;

async function nameOf(userId: string): Promise<string> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
  return u?.name ?? "";
}

async function send(inputs: NotificationInput[]): Promise<void> {
  if (inputs.length === 0) return;
  try {
    await createNotifications(inputs);
  } catch (err) {
    console.error("[attendance] gửi thông báo lỗi", err instanceof Error ? err.message : "unknown");
  }
}

export interface PendingStep {
  kind: AttendanceTicketKind;
  /** Cấp vừa tới. */
  level: "mgr" | "hr" | "ceo";
  submitterId: string;
  /** Quản lý trực tiếp hợp lệ (chỉ cấp mgr). */
  managerUserId: string | null;
  /** Mã phiếu OT / ngày công "DD/MM/YYYY". */
  title: string;
}

/** Báo những người đến lượt duyệt (bỏ người gửi + người vừa bấm). */
export async function notifyPendingSteps(steps: readonly PendingStep[], actorId: string): Promise<void> {
  try {
    const roleUsers = new Map<"hr" | "ceo", string[]>();
    const names = new Map<string, string>();
    const inputs: NotificationInput[] = [];
    for (const s of steps) {
      let recipients: string[];
      if (s.level === "mgr") recipients = s.managerUserId ? [s.managerUserId] : [];
      else {
        if (!roleUsers.has(s.level)) roleUsers.set(s.level, await roleLevelUserIds(s.level));
        recipients = roleUsers.get(s.level) ?? [];
      }
      recipients = recipients.filter((id) => id !== s.submitterId && id !== actorId);
      if (recipients.length === 0) continue;
      if (!names.has(s.submitterId)) names.set(s.submitterId, await nameOf(s.submitterId));
      const text = s.kind === "ot" ? NOTICE.otRequest(names.get(s.submitterId) ?? "", s.title) : NOTICE.corrRequest(names.get(s.submitterId) ?? "", s.title);
      for (const userId of recipients) {
        inputs.push({ userId, type: ATTENDANCE_NOTICE_TYPE.request, group: "approve", link: ATTENDANCE_APPROVE_LINK, ...text });
      }
    }
    await send(inputs);
  } catch (err) {
    console.error("[attendance] tìm người nhận thông báo lỗi", err instanceof Error ? err.message : "unknown");
  }
}

export interface TicketResult {
  kind: AttendanceTicketKind;
  submitterId: string;
  title: string;
  outcome: "approved" | "rejected";
  reason: string | null;
}

/** Báo người gửi khi phiếu xong (duyệt bước cuối) hoặc bị từ chối / trả sửa. */
export async function notifySubmitters(results: readonly TicketResult[], actorId: string): Promise<void> {
  try {
    const actor = results.some((r) => r.outcome === "rejected") ? await nameOf(actorId) : "";
    const inputs: NotificationInput[] = results
      .filter((r) => r.submitterId !== actorId)
      .map((r) => {
        const text =
          r.kind === "ot"
            ? r.outcome === "approved"
              ? NOTICE.otApproved(r.title)
              : NOTICE.otReturned(r.title, actor, r.reason ?? "")
            : r.outcome === "approved"
              ? NOTICE.corrApproved(r.title)
              : NOTICE.corrRejected(r.title, actor, r.reason ?? "");
        return {
          userId: r.submitterId,
          type: ATTENDANCE_NOTICE_TYPE.result,
          group: "approve" as const,
          link: r.kind === "ot" ? OT_MINE_LINK : ATTENDANCE_MINE_LINK,
          title: text.title.slice(0, 255),
          message: text.message.slice(0, 2000),
        };
      });
    await send(inputs);
  } catch (err) {
    console.error("[attendance] báo người gửi lỗi", err instanceof Error ? err.message : "unknown");
  }
}
