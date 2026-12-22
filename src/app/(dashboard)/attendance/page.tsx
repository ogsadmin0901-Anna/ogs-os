import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageBanner, OsTabs } from "@/components/os/os-ui";
import { AttendancePanel } from "@/components/attendance/attendance-panel";
import { UnderConstruction } from "@/components/os/under-construction";
import { requireAuth } from "@/lib/require-auth";
import { v63RoleOf } from "@/lib/rbac/forbidden";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";
import { attendanceTabAllowed, parseAttendanceTab, visibleAttendanceTabs, type AttendanceTab } from "@/lib/app-shell/v63-frame-model";
import { currentVnMonth, monthKey } from "@/lib/attendance/attendance-model";

// Chấm công & OT (W39 — OGS-194), mục chung của mọi vai trò: ai đăng nhập cũng chấm được (kể cả CEO, người chưa có vai trò V6.3).
// Tab "Chấm công của tôi": khối hôm nay (Check IN / Check OUT) + lịch sử theo tháng. Dữ liệu đọc / ghi qua /api/v1/attendance/* — API
// chỉ đụng dòng của chính người gọi.
// OGS-214 (khung V6.3): 4 tab ?tab= mine · my-ot (chỉ Commercial Staff) · ot-approve (Commercial Manager, People, CEO) · report (CEO,
// People). 3 tab sau "Đang xây dựng" (nội dung ở OGS-195). Tab ngoài vai bị ẩn; mở link trực tiếp → màn Không có quyền (403).
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireAuth();
  const [params, role, t, tNav] = await Promise.all([
    searchParams,
    v63RoleOf(session.user.id),
    getTranslations("components.attendance"),
    getTranslations("common.v63Nav.label"),
  ]);
  const tab = parseAttendanceTab(params.tab);
  if (!attendanceTabAllowed(tab, role)) forbidden();
  const label: Record<AttendanceTab, string> = {
    mine: t("tabMine"),
    "my-ot": t("tabMyOt"),
    "ot-approve": t("tabOtApprove"),
    report: t("tabReport"),
  };
  const tabs = visibleAttendanceTabs(role).map((key) => ({
    key,
    label: label[key],
    href: key === "mine" ? V63_HREF.attendance : `${V63_HREF.attendance}?tab=${key}`,
  }));
  return (
    <div data-page="attendance" data-attendance-tab={tab}>
      <PageBanner title={tNav("attendance")} />
      <OsTabs ariaLabel={t("tabsLabel")} active={tab} tabs={tabs} />
      {tab === "mine" ? <AttendancePanel currentMonth={monthKey(currentVnMonth(new Date()))} /> : <UnderConstruction title={label[tab]} tab />}
    </div>
  );
}
