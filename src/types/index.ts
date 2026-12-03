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
    } & DefaultSession["user"];
  }
  interface JWT {
    id?: string;
    role?: UserRole;
  }
}
