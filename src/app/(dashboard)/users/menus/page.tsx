import { redirect } from "next/navigation";
import { settingsTabHref } from "@/lib/settings/settings-tabs-model";

// Left Menu đã chuyển vào trang Cài đặt, tab "Left Menu" (OGS-18) — giữ link cũ / bookmark. Quyền kiểm ở /settings.
export default function MenuProfilesRedirect() {
  redirect(settingsTabHref("menu"));
}
