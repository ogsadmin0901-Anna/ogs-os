import { DefaultSession } from "next-auth";

export type UserRole = "ADMIN" | "QA" | "DEV";

declare module "next-auth" {
  interface User {
    role?: UserRole;
  }
  interface Session {
    user: {
      id: string;
      role: UserRole;
      /** Lúc đăng nhập (ms) — OGS-236 cắt phiên cũ khi Admin / CEO đặt lại mật khẩu. Phiên cũ hơn bản này: undefined. */
      loginAt?: number;
    } & DefaultSession["user"];
  }
  interface JWT {
    id?: string;
    role?: UserRole;
    loginAt?: number;
  }
}
