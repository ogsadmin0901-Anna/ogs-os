import { getTranslations } from "next-intl/server";
import { PageBanner, OsTabs } from "@/components/os/os-ui";
import { AttendancePanel } from "@/components/attendance/attendance-panel";
import { requireAuth } from "@/lib/require-auth";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";
import { currentVnMonth, monthKey } from "@/lib/attendance/attendance-model";

// Chấm công & OT (W39 — OGS-194), mục chung của mọi vai trò: ai đăng nhập cũng chấm được (kể cả CEO, người chưa có vai trò V6.3).
// Tab "Chấm công của tôi": khối hôm nay (Check IN / Check OUT) + lịch sử theo tháng. Dữ liệu đọc / ghi qua /api/v1/attendance/* — API
// chỉ đụng dòng của chính người gọi. OT, duyệt OT, báo cáo, sửa công: việc Bổ sung · 02.
export const dynamic = "force-dynamic";

export default async function Page() {
  await requireAuth();
  const t = await getTranslations("components.attendance");
  const tNav = await getTranslations("common.v63Nav.label");
  return (
    <div data-page="attendance">
      <PageBanner title={tNav("attendance")} />
      <OsTabs ariaLabel={t("tabsLabel")} active="mine" tabs={[{ key: "mine", label: t("tabMine"), href: V63_HREF.attendance }]} />
      <AttendancePanel currentMonth={monthKey(currentVnMonth(new Date()))} />
    </div>
  );
}
