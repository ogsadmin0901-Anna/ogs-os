import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { OsTabs } from "@/components/os/os-ui";
import { AttendancePanel } from "@/components/attendance/attendance-panel";
import { OtMinePanel } from "@/components/attendance/ot-mine-panel";
import { OtApprovePanel } from "@/components/attendance/ot-approve-panel";
import { OtReportPanel } from "@/components/attendance/ot-report-panel";
import { AttendanceSettingsPanel } from "@/components/attendance/attendance-settings-panel";
import { requireAuth } from "@/lib/require-auth";
import { v63RolesOf } from "@/lib/rbac/forbidden";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";
import { attendanceTabAllowed, parseAttendanceTab, visibleAttendanceTabs, type AttendanceTab } from "@/lib/app-shell/v63-frame-model";
import { currentVnMonth, monthKey, workDateOf, ymdOf } from "@/lib/attendance/attendance-model";
import { canLockOtPeriod } from "@/lib/attendance/ot-model";
import { loadOtDepartmentOptions, otActorOf } from "@/lib/attendance/ot-server";
import { isDirectManager } from "@/lib/attendance/attendance-people-server";

// Chấm công & OT (W39 — OGS-194), mục chung của mọi vai trò: ai đăng nhập cũng chấm được (kể cả CEO, người chưa có vai trò V6.3).
// Tab "Chấm công của tôi": khối hôm nay (Check IN / Check OUT) + lịch sử theo tháng. Dữ liệu đọc / ghi qua /api/v1/attendance/* — API
// chỉ đụng dòng của chính người gọi.
// OGS-214 (khung V6.3): 4 tab ?tab= mine · my-ot (chỉ Commercial Staff) · ot-approve (Commercial Manager, People, CEO) · report (CEO,
// People). Tab ngoài vai bị ẩn; mở link trực tiếp → màn Không có quyền (403).
// OGS-195: 3 tab OT — OT của tôi (gửi / sửa và gửi lại), Duyệt OT (duyệt / trả sửa theo lô), Báo cáo (lọc Kỳ + Bộ phận, xuất Excel, Khoá
// kỳ chỉ People). Dữ liệu đọc / ghi qua /api/v1/attendance/ot/* — API tự kiểm vai + quyền (403), màn chỉ ẩn tab / nút.
// OGS-231: tiêu đề "Chấm công & OT" do khung chung in — trang không in lại.
// OGS-246: tab "Cài đặt chấm công" (?tab=settings, CEO / People / Tài chính & Nhân sự) — Quy tắc tính công + Ngày nghỉ lễ; API
// /api/v1/attendance/settings, /api/v1/attendance/holidays tự kiểm quyền xem / sửa (403).
// OGS-423: quản lý trực tiếp theo hồ sơ (Employee.managerId) thấy Duyệt OT + Báo cáo (người mình quản lý) dù không giữ vai Quản lý. Tab
// "Chấm công của tôi" giữ nguyên, chỉ thêm nút "Đề nghị chỉnh công".
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireAuth();
  const [params, role, t, directManager] = await Promise.all([
    searchParams,
    v63RolesOf(session.user.id),
    getTranslations("components.attendance"),
    isDirectManager(session.user.id),
  ]);
  const now = new Date();
  const tab = parseAttendanceTab(params.tab);
  const facts = { directManager };
  if (!attendanceTabAllowed(tab, role, facts)) forbidden();
  const label: Record<AttendanceTab, string> = {
    mine: t("tabMine"),
    "my-ot": t("tabMyOt"),
    "ot-approve": t("tabOtApprove"),
    report: t("tabReport"),
    settings: t("tabSettings"),
  };
  const tabs = visibleAttendanceTabs(role, facts).map((key) => ({
    key,
    label: label[key],
    href: key === "mine" ? V63_HREF.attendance : `${V63_HREF.attendance}?tab=${key}`,
  }));
  return (
    <div data-page="attendance" data-attendance-tab={tab}>
      <OsTabs ariaLabel={t("tabsLabel")} active={tab} tabs={tabs} />
      {tab === "mine" ? (
        <AttendancePanel currentMonth={monthKey(currentVnMonth(now))} />
      ) : tab === "my-ot" ? (
        <OtMinePanel today={ymdOf(workDateOf(now))} />
      ) : tab === "ot-approve" ? (
        <OtApprovePanel />
      ) : tab === "settings" ? (
        <AttendanceSettingsPanel currentYear={currentVnMonth(now).year} />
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
