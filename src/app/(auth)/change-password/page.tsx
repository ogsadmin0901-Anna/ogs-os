import { redirect } from "next/navigation";
import { auth, signOut } from "@/lib/auth";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { isSessionRevoked } from "@/lib/users/password-reset-model";
import { ChangePasswordScreen } from "./change-password-screen";

// Màn buộc đổi mật khẩu (OGS-236): Admin / CEO vừa đặt mật khẩu tạm → mọi trang web chuyển về đây (layout dashboard + requireAuth)
// cho tới khi người dùng tự đổi xong. Không phải đổi nữa → vào Việc của tôi. Phiên đã bị cắt / tài khoản bị khóa → đăng xuất.
export default async function ChangePasswordPage() {
  const session = await auth();
  if (!isId(session?.user?.id)) redirect("/login");
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { username: true, accountStatus: true, mustChangePassword: true, passwordResetAt: true },
  });
  if (!user || user.accountStatus === "LOCKED" || isSessionRevoked(session.user.loginAt, user.passwordResetAt)) {
    redirect("/api/force-logout");
  }
  if (!user.mustChangePassword) redirect(MY_WORK_HREF);

  async function handleSignOut() {
    "use server";
    await signOut({ redirect: true, redirectTo: "/login" });
  }

  return <ChangePasswordScreen username={user.username} signOutAction={handleSignOut} />;
}
