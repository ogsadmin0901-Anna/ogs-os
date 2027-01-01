import { forbidden } from "next/navigation";
import { Clock } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { HrNav } from "@/components/hr/hr-ui";
import { OsTabs } from "@/components/os/os-ui";
import { OtApprovePanel } from "@/components/attendance/ot-approve-panel";
import { OtReportPanel } from "@/components/attendance/ot-report-panel";
import { AttendanceSettingsPanel } from "@/components/attendance/attendance-settings-panel";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { hrAttendanceHref, hrAttendanceTabs, parseHrAttendanceTab, type HrAttendanceTab } from "@/lib/hr/people-nav-model";
import { v63RolesOf } from "@/lib/rbac/forbidden";
import { attendanceTabAllowed } from "@/lib/app-shell/v63-frame-model";
import { currentVnMonth, monthKey } from "@/lib/attendance/attendance-model";
import { canLockOtPeriod } from "@/lib/attendance/ot-model";
import { loadOtDepartmentOptions, otActorOf } from "@/lib/attendance/ot-server";
import { isDirectManager } from "@/lib/attendance/attendance-people-server";

// Tab 7 "Chấm công & OT" của People (OGS-204 → OGS-416 thành tab thật): màn quản lý Báo cáo · Duyệt OT · Cài đặt chấm công, dùng lại
// đúng các khối của trang /attendance (OGS-195, OGS-246). Ai thấy mục nào theo attendanceTabAllowed — cùng luật /attendance; API
// /api/v1/attendance/* tự kiểm vai lại (403). Mở ?tab= ngoài quyền → màn Không có quyền như /attendance.
// AC4: "Chấm công của tôi" / "OT của tôi" KHÔNG có ở đây — chỉ ở mục Chấm công & OT của menu trái (/attendance).
// OGS-423: quản lý trực tiếp theo hồ sơ cũng thấy Duyệt OT + Báo cáo (team mình). Duyệt OT có thêm khối Đề nghị chỉnh công.
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function HrAttendancePage({ searchParams }: { searchParams: SearchParams }) {
  const [{ session, viewer }, params] = await Promise.all([requireHrDirectoryPage(), searchParams]);
  const [nav, role, t, ta, directManager] = await Promise.all([
    loadHrNavAccess(session, viewer),
    v63RolesOf(session.user.id),
    getTranslations("app.dashboard.hr.attendance.page"),
    getTranslations("components.attendance"),
    isDirectManager(session.user.id),
  ]);
  const visible = hrAttendanceTabs((tab) => attendanceTabAllowed(tab, role, { directManager }));
  const tab = parseHrAttendanceTab(params.tab, visible);
  if (tab === "forbidden") forbidden();
  const label: Record<HrAttendanceTab, string> = {
    report: ta("tabReport"),
    "ot-approve": ta("tabOtApprove"),
    settings: ta("tabSettings"),
  };
  const now = new Date();
  return (
    <div className="min-w-0 space-y-5" data-hr-attendance-tab={tab ?? "none"}>
      <HrNav access={nav} />
      {tab === null ? (
        <section
          data-screen-state="empty"
          className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center"
        >
          <Clock className="size-8 text-slate-300" aria-hidden />
          <p className="text-[14px] font-semibold text-slate-700">{t("khongCoMuc")}</p>
          <p className="max-w-md text-[13px] text-slate-500">{t("khongCoMucMoTa")}</p>
        </section>
      ) : (
        <div className="min-w-0">
          <OsTabs ariaLabel={t("mucCon")} active={tab} tabs={visible.map((key) => ({ key, label: label[key], href: hrAttendanceHref(key) }))} />
          {tab === "ot-approve" ? (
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
      )}
    </div>
  );
}
