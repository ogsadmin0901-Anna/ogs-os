import { redirect } from "next/navigation";
import { settingsTabHref } from "@/lib/settings/settings-tabs-model";

// Cài đặt giao diện đã chuyển vào trang Cài đặt, tab "Giao diện" (OGS-18) — giữ link cũ / bookmark. Quyền kiểm ở /settings.
export default function AppearanceSettingsRedirect() {
  redirect(settingsTabHref("appearance"));
}
