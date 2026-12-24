"use server";

import { after } from "next/server";
import { headers } from "next/headers";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { createNotifications } from "@/lib/notify";
import { AGENT_WHERE } from "@/lib/agent/agent-where";
import { CEO_ROLE_KEYS } from "@/lib/rbac/role-admin-model";
import {
  clientIpOf,
  FORGOT_LIMIT,
  forgotLookupOf,
  forgotRateKey,
  PASSWORD_RESET_NOTIFICATION_LINK,
  PASSWORD_RESET_NOTIFICATION_TYPE,
  RESET_REQUEST_TITLE,
  resetRequestMessage,
} from "@/lib/users/password-reset-model";

// Quên mật khẩu (OGS-236 — phương án dự phòng khi chưa có gửi email): người CHƯA đăng nhập gửi tên đăng nhập hoặc email công việc →
// thông báo tới Admin / CEO đang hoạt động, Admin đặt mật khẩu tạm ở /users. Chống dò tài khoản: luôn trả cùng một kết quả, việc tra
// tài khoản + gửi thông báo chạy SAU khi đã trả lời (after) nên thời gian phản hồi như nhau. Giới hạn 3 lần / 15 phút cho mỗi IP và mỗi
// tài khoản (Redis — mất Redis thì cho qua như mọi giới hạn khác của OS). Không nhận / ghi mật khẩu.

/** Người nhận: tài khoản người (không phải bot) đang hoạt động, là Admin (loại tài khoản hoặc vai trò Admin) hoặc giữ vai CEO. */
const RECIPIENT_WHERE = {
  accountStatus: "ACTIVE",
  NOT: AGENT_WHERE,
  role: { not: "SYSTEM" },
  OR: [
    { role: "ADMIN" },
    { roleAssignments: { some: { role: { OR: [{ isAdmin: true }, { key: { in: [...CEO_ROLE_KEYS] } }] } } } },
  ],
} satisfies Prisma.UserWhereInput;

async function notifyAdmins(identifier: unknown, ip: string): Promise<void> {
  const ipHit = await rateLimit(forgotRateKey.ip(ip), FORGOT_LIMIT.count, FORGOT_LIMIT.windowSeconds);
  if (!ipHit.success) return;
  const lookup = forgotLookupOf(identifier);
  if (!lookup) return;
  // Tài khoản bị khóa / chờ kích hoạt vẫn gửi để Admin xử lý (spec mục 9).
  const user =
    (await db.user.findUnique({ where: { username: lookup.username }, select: { id: true, name: true, username: true, role: true, employee: { select: { fullName: true } } } })) ??
    (lookup.workEmail
      ? (await db.employee.findUnique({
          where: { workEmail: lookup.workEmail },
          select: { fullName: true, user: { select: { id: true, name: true, username: true, role: true } } },
        }).then((emp) => (emp?.user ? { ...emp.user, employee: { fullName: emp.fullName } } : null)))
      : null);
  if (!user || user.role === "SYSTEM") return;
  const accountHit = await rateLimit(forgotRateKey.account(user.id), FORGOT_LIMIT.count, FORGOT_LIMIT.windowSeconds);
  if (!accountHit.success) return;

  const recipients = await db.user.findMany({ where: RECIPIENT_WHERE, select: { id: true } });
  const message = resetRequestMessage(user.employee?.fullName || user.name, user.username);
  await createNotifications(
    recipients.map((r) => ({
      userId: r.id,
      type: PASSWORD_RESET_NOTIFICATION_TYPE,
      group: "system" as const,
      title: RESET_REQUEST_TITLE,
      message,
      link: PASSWORD_RESET_NOTIFICATION_LINK,
    })),
  );
}

/**
 * Gửi yêu cầu Quên mật khẩu. Luôn trả `{ ok: true }` — có tài khoản hay không, vượt giới hạn hay không — màn hình hiện cùng một câu.
 */
export async function requestPasswordReset(identifier: string): Promise<{ ok: true }> {
  const h = await headers();
  const ip = clientIpOf(h.get("x-forwarded-for"), h.get("x-real-ip"));
  after(() =>
    notifyAdmins(identifier, ip).catch((err: unknown) =>
      // Chỉ ghi tên lỗi — không ghi ô người dùng gõ.
      console.error("[password-reset] không gửi được yêu cầu", err instanceof Error ? err.name : "unknown"),
    ),
  );
  return { ok: true };
}
