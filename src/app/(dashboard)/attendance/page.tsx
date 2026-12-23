import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageBanner, OsTabs } from "@/components/os/os-ui";
import { AttendancePanel } from "@/components/attendance/attendance-panel";
import { OtMinePanel } from "@/components/attendance/ot-mine-panel";
import { OtApprovePanel } from "@/components/attendance/ot-approve-panel";
import { OtReportPanel } from "@/components/attendance/ot-report-panel";
import { requireAuth } from "@/lib/require-auth";
import { v63RoleOf } from "@/lib/rbac/forbidden";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";
import { attendanceTabAllowed, parseAttendanceTab, visibleAttendanceTabs, type AttendanceTab } from "@/lib/app-shell/v63-frame-model";
import { currentVnMonth, monthKey, workDateOf, ymdOf } from "@/lib/attendance/attendance-model";
import { canLockOtPeriod } from "@/lib/attendance/ot-model";
import { loadOtDepartmentOptions, otActorOf } from "@/lib/attendance/ot-server";

// Chấm công & OT (W39 — OGS-194), mục chung của mọi vai trò: ai đăng nhập cũng chấm được (kể cả CEO, người chưa có vai trò V6.3).
// Tab "Chấm công của tôi": khối hôm nay (Check IN / Check OUT) + lịch sử theo tháng. Dữ liệu đọc / ghi qua /api/v1/attendance/* — API
// chỉ đụng dòng của chính người gọi.
// OGS-214 (khung V6.3): 4 tab ?tab= mine · my-ot (chỉ Commercial Staff) · ot-approve (Commercial Manager, People, CEO) · report (CEO,
// People). Tab ngoài vai bị ẩn; mở link trực tiếp → màn Không có quyền (403).
// OGS-195: 3 tab OT — OT của tôi (gửi / sửa và gửi lại), Duyệt OT (duyệt / trả sửa theo lô), Báo cáo (lọc Kỳ + Bộ phận, xuất Excel, Khoá
// kỳ chỉ People). Dữ liệu đọc / ghi qua /api/v1/attendance/ot/* — API tự kiểm vai + quyền (403), màn chỉ ẩn tab / nút.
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
  const now = new Date();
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
      {tab === "mine" ? (
        <AttendancePanel currentMonth={monthKey(currentVnMonth(now))} />
      ) : tab === "my-ot" ? (
        <OtMinePanel today={ymdOf(workDateOf(now))} />
      ) : tab === "ot-approve" ? (
        <OtApprovePanel />
      ) : (
        <OtReportPanel
          currentPeriod={monthKey(currentVnMonth(now))}
          departments={await loadOtDepartmentOptions()}
          canLock={canLockOtPeriod(await otActorOf(session.user.id))}
        />
      )}
    </div>
  );
}
