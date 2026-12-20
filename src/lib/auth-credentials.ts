import "server-only";
import { z } from "zod";

// Kiểm tên đăng nhập + mật khẩu — DÙNG CHUNG cho đăng nhập Web (NextAuth Credentials, src/lib/auth.ts) và Ogs OS App
// (POST /api/mobile/v1/auth/login). Cùng giới hạn tần suất, cùng chống dò tài khoản (thời gian như nhau, chỉ báo "bị khoá" khi đúng
// mật khẩu). Import trễ (bcrypt / db / redis) để file vẫn nhẹ khi bị kéo vào bundle khác.

/** Username 1–50 ký tự như createUserSchema (src/actions/users.ts) / cột User.username. */
export const credentialsSchema = z.object({
  username: z.string().min(1).max(50),
  password: z.string().min(1),
});

/**
 * bcrypt hash (cost 12 như mật khẩu thật) của một chuỗi ngẫu nhiên đã bỏ đi — KHÔNG phải bí mật. Username không tồn
 * tại vẫn chạy đúng một lần compare với hash này → thời gian phản hồi như sai mật khẩu, không dò được username.
 */
const TIMING_EQUALIZER_HASH = "$2b$12$TlgM.LY1mrY.MRRyBVqVI.46b7.1LDlkmRlqkzs.A8iAwz8y.lSEa";

export interface CredentialUser {
  id: string;
  name: string;
  username: string;
  role: string;
}

export type CredentialsResult =
  | { status: "ok"; user: CredentialUser }
  /** Sai dữ liệu / user không tồn tại / sai mật khẩu — cùng một kết quả. */
  | { status: "invalid" }
  | { status: "locked" }
  | { status: "rate_limited" };

/** So mật khẩu; không có hash (user không tồn tại) vẫn compare với hash giả rồi trả false. */
async function passwordMatches(password: string, passwordHash: string | undefined): Promise<boolean> {
  const { compare } = await import("bcryptjs");
  const matches = await compare(password, passwordHash ?? TIMING_EQUALIZER_HASH);
  return passwordHash !== undefined && matches;
}

export async function checkCredentials(input: unknown): Promise<CredentialsResult> {
  const parsed = credentialsSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid" };
  const { username, password } = parsed.data;

  // 5 lần / phút / username (Redis, fail-open). Xét TRƯỚC khi tra DB → user lạ cũng bị chặn y hệt user thật.
  const { rateLimitLogin } = await import("@/lib/rate-limit");
  const { success } = await rateLimitLogin(username);
  if (!success) return { status: "rate_limited" };

  const { db } = await import("@/lib/db");
  const user = await db.user.findUnique({
    where: { username },
    select: { id: true, name: true, username: true, password: true, role: true, accountStatus: true },
  });

  // User không tồn tại / sai mật khẩu → cùng một kết quả, cùng thời gian.
  const isValid = await passwordMatches(password, user?.password);
  if (!user || !isValid) return { status: "invalid" };
  // Chỉ báo "bị khoá" khi ĐÚNG mật khẩu → người không biết mật khẩu không dò được tài khoản nào tồn tại / bị khoá.
  const { isLockedStatus } = await import("@/lib/users/account-status-model");
  if (isLockedStatus(user.accountStatus)) return { status: "locked" };
  // OGS-168: đăng nhập lần đầu thành công → Chờ kích hoạt sang Đang hoạt động (WHERE chặn đè trạng thái vừa bị khóa cùng lúc).
  if (user.accountStatus === "PENDING") {
    await db.user
      .updateMany({ where: { id: user.id, accountStatus: "PENDING" }, data: { accountStatus: "ACTIVE", locked: false } })
      .catch((err: unknown) => console.error("[auth] không ghi được kích hoạt tài khoản", err)); // lần đăng nhập sau ghi lại
  }
  return { status: "ok", user: { id: user.id, name: user.name, username: user.username, role: user.role } };
}
