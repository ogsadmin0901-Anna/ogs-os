import "server-only";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import type { AuthSession } from "@/lib/require-auth";
import { writeDeniedAudit } from "@/lib/audit/audit-log";
import { isDenialMessage, type AuditEntityType } from "@/lib/audit/audit-model";
import { PERMISSION_DENIAL_MESSAGES } from "@/lib/users/users-api-model";

// OGS-421 (spec mục 9): gọi thẳng API / action để tự nâng quyền, gán CEO, bật quyền xem lương… mà bị từ chối → vẫn ghi 1 dòng nhật ký
// "access.denied" (ai, lúc nào, định làm gì, lý do). Lỗi dữ liệu / lỗi khác không ghi. Câu lỗi gốc vẫn ném lại nguyên vẹn.

export interface DeniedContext {
  entityType: AuditEntityType;
  /** Đối tượng bị nhắm tới (mã user / mã vai trò) — dữ liệu client gửi, chỉ cắt độ dài khi ghi. */
  entityId: unknown;
  /** Thao tác định làm (vd "user.role.set"). */
  attempted: string;
  /** Mã vai / mã quyền / cờ định đặt — không có mật khẩu, số lương. */
  detail?: Record<string, unknown>;
}

/**
 * Chạy phần kiểm quyền + ghi của 1 action; bị từ chối vì không có quyền → ghi access.denied rồi ném lại lỗi gốc. Kiểm đăng nhập /
 * quyền nền (requirePermission) vẫn đứng ở dòng đầu action, trước khi gọi hàm này.
 */
export async function withDeniedAudit<T>(session: AuthSession, ctx: DeniedContext, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof ActionError && isDenialMessage(err.message, PERMISSION_DENIAL_MESSAGES)) {
      await writeDeniedAudit(db, {
        actorId: session.user.id,
        entityType: ctx.entityType,
        entityId: typeof ctx.entityId === "string" && ctx.entityId ? ctx.entityId : "-",
        attempted: ctx.attempted,
        reason: err.message,
        detail: ctx.detail,
      });
    }
    throw err;
  }
}
