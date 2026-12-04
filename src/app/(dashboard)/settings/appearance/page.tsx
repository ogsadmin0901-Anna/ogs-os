import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/require-auth";
import { isAdminUser } from "@/lib/rbac/can";
import { getAppearanceSettings } from "@/actions/app-settings";
import { resolveAppName } from "@/lib/branding-model";
import { AppearanceSettingsForm } from "@/components/branding/appearance-settings-form";

// Cài đặt giao diện (OGS-9): tên ứng dụng, logo, màu chủ đạo — chỉ admin hệ thống; người khác bị đưa về Calendar (mục menu cũng ẩn).
export const metadata = { title: "Cài đặt giao diện" };

export default async function AppearanceSettingsPage() {
  const session = await requireAuth().catch(() => null);
  if (!session) redirect("/login");
  if (!(await isAdminUser(session.user.id))) redirect("/calendar");
  const settings = await getAppearanceSettings();

  return (
    <div className="max-w-5xl space-y-5">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Cài đặt giao diện</h1>
        <p className="mt-1 text-[13px] text-slate-500">
          Tên, logo và màu chủ đạo dùng chung cho mọi người — thanh menu, trang đăng nhập, tab trình duyệt. Lưu xong, người khác thấy khi tải
          lại trang.
        </p>
      </div>
      <AppearanceSettingsForm initial={settings} defaultName={resolveAppName(null, process.env.NEXT_PUBLIC_APP_NAME)} />
    </div>
  );
}
