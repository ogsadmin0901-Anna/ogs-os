import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { checkCredentials } from "@/lib/auth-credentials";
import { authConfig, LOGIN_ERROR_CODE } from "@/lib/auth.config";
import type { UserRole } from "@/types";

// Auth.js v5 chỉ đưa mã lỗi về client (?error=CredentialsSignin&code=…) khi authorize() ném lớp con của
// CredentialsSignin; Error thường bị gói thành "Configuration" và mất mã. return null → mã mặc định "credentials".
class AccountLockedError extends CredentialsSignin {
  code = LOGIN_ERROR_CODE.ACCOUNT_LOCKED;
}

class TooManyAttemptsError extends CredentialsSignin {
  code = LOGIN_ERROR_CODE.TOO_MANY_ATTEMPTS;
}

// Full instance (Node runtime): authConfig edge-safe + Credentials (bcrypt/db/rate-limit).
export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  events: {
    // OGS-436: tự bấm Đăng xuất trên web → đóng dòng phiên của cookie đó (không còn hiện là phiên mở ở màn Người dùng của CEO).
    async signOut(message) {
      if (!("token" in message) || !message.token) return;
      const { endOwnWebSession } = await import("@/lib/users/login-session-server");
      await endOwnWebSession(message.token.id, message.token.loginAt);
    },
  },
  providers: [
    Credentials({
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        // Luật kiểm dùng chung với Ogs OS App (src/lib/auth-credentials.ts).
        const result = await checkCredentials(credentials);
        if (result.status === "rate_limited") throw new TooManyAttemptsError("Vượt giới hạn số lần đăng nhập"); // message chỉ vào log server
        if (result.status === "locked") throw new AccountLockedError("Tài khoản bị khoá");
        if (result.status !== "ok") return null;
        const { user } = result;
        return {
          id: user.id,
          name: user.name,
          email: user.username,
          role: user.role as UserRole,
        };
      },
    }),
  ],
});
