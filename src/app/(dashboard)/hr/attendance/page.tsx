import { Clock } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { HrNav } from "@/components/hr/hr-ui";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";

// Tab "Chấm công & OT" của People (OGS-204) — tạm hiện "Sắp có"; gắn dữ liệu khi việc V6.3 Bổ sung · 02 (Chấm công) xong.
export default async function HrAttendancePage() {
  const t = await getTranslations("app.dashboard.hr.attendance.page");
  const { session, viewer } = await requireHrDirectoryPage();
  const nav = await loadHrNavAccess(session, viewer);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("title")}</h1>
      </div>
      <HrNav access={nav} />
      <section
        data-screen-state="coming-soon"
        className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center"
      >
        <Clock className="size-8 text-slate-300" aria-hidden />
        <p className="text-[14px] font-semibold text-slate-700">{t("sapCo")}</p>
        <p className="max-w-md text-[13px] text-slate-500">{t("moTa")}</p>
      </section>
    </div>
  );
}
