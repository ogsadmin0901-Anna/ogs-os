import { Hammer } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { HrNav } from "@/components/hr/hr-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";

// Tab 2 "Công việc" của khung People (OGS-416, G5): chỉ ô trống "Đang làm" — không số, không dữ liệu. Nội dung thật thuộc việc riêng của
// tab 2. Ai vào được khu People đều thấy (requireHrDirectoryPage).
export default async function HrWorkPage() {
  const [{ session, viewer }, t] = await Promise.all([requireHrDirectoryPage(), getTranslations("app.dashboard.hr.work.page")]);
  const nav = await loadHrNavAccess(session, viewer);
  return (
    <div className="min-w-0 space-y-5">
      <HrNav access={nav} />
      <ScreenEmpty title={t("dangLam")} hint={t("moTa")} icon={<Hammer size={22} aria-hidden />} />
    </div>
  );
}
