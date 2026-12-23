import Link from "next/link";
import { Clock } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { HrNav } from "@/components/hr/hr-ui";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { v63RoleOf } from "@/lib/rbac/forbidden";
import { attendanceTabAllowed } from "@/lib/app-shell/v63-frame-model";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";

// Tab "Chấm công & OT" của People (OGS-204). OGS-195: báo cáo nằm ở tab Báo cáo của trang Chấm công & OT (/attendance?tab=report) — People
// và CEO thấy nút mở; vai khác (không mở được tab Báo cáo) vẫn thấy "Sắp có".
export default async function HrAttendancePage() {
  const t = await getTranslations("app.dashboard.hr.attendance.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const [nav, role] = await Promise.all([loadHrNavAccess(session, viewer), v63RoleOf(session.user.id)]);
  const canReport = attendanceTabAllowed("report", role);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("title")}</h1>
      </div>
      <HrNav access={nav} />
      <section
        data-screen-state={canReport ? "link" : "coming-soon"}
        className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center"
      >
        <Clock className="size-8 text-slate-300" aria-hidden />
        <p className="text-[14px] font-semibold text-slate-700">{canReport ? t("baoCaoTitle") : t("sapCo")}</p>
        <p className="max-w-md text-[13px] text-slate-500">{canReport ? t("baoCaoMoTa") : t("moTa")}</p>
        {canReport && (
          <Link
            href={`${V63_HREF.attendance}?tab=report`}
            className="mt-2 inline-flex h-9 items-center rounded-lg bg-os-primary px-3 text-[13px] font-semibold text-white hover:bg-os-primary-hover"
          >
            {t("moBaoCao")}
          </Link>
        )}
      </section>
    </div>
  );
}
