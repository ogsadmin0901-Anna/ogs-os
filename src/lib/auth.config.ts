import type { NextAuthConfig } from "next-auth";
import type { UserRole } from "@/types";

/**
 * Mã lỗi đăng nhập Auth.js trả về client (`?error=CredentialsSignin&code=…`) khi authorize() ném lớp con của
 * CredentialsSignin (src/lib/auth.ts). Sai mật khẩu / user không tồn tại dùng mã mặc định "credentials".
 * Để ở file edge/client-safe này để trang /login import được.
 */
export const LOGIN_ERROR_CODE = {
  ACCOUNT_LOCKED: "account_locked",
  TOO_MANY_ATTEMPTS: "too_many_attempts",
} as const;

/**
 * Edge-safe NextAuth config — KHÔNG có Credentials provider (bcrypt/db/redis).
 * Dùng cho middleware để bundle middleware nhẹ. Credentials thật thêm ở auth.ts (Node runtime).
 */
export const authConfig = {
  // Self-hosted sau nginx (reverse proxy): tin X-Forwarded-Host/Proto → tránh lỗi UntrustedHost khi login
  trustHost: true,
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  pages: {
    signIn: "/login",
  },
  providers: [],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role as UserRole;
        // OGS-236: mốc đăng nhập (ms) — Admin / CEO đặt lại mật khẩu sau mốc này thì phiên bị cắt (src/lib/require-auth.ts).
        // Không dùng token.iat: Auth.js ký lại JWT (iat mới) mỗi lần gia hạn phiên.
        token.loginAt = Date.now();
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as UserRole;
        session.user.loginAt = typeof token.loginAt === "number" ? token.loginAt : undefined;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
