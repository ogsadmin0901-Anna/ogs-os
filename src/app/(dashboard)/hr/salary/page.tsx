import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { HrNav } from "@/components/hr/hr-ui";
import { SalaryHistoryView } from "@/components/hr/salary-history-view";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { isId } from "@/lib/ids";
import { loadEmployeeRows } from "@/lib/hr/queries";
import { logHrAccess } from "@/lib/hr/salary-server";
import { deniedRedirectHref } from "@/lib/rbac/project-gate-model";

// Tab "Lịch sử hiệu lực lương" của People (OGS-204, G2): chọn 1 nhân viên → hiện tab Lương của hồ sơ (OGS-68, SalaryTab). Chỉ người có
// quyền lương (hr.salary — canAccessSalary); không có → ghi log "bị từ chối" rồi về Việc của tôi kèm "Không có quyền". Trang KHÔNG gửi
// số tiền nào: SalaryTab tự tải qua action getEmployeeSalary (kiểm quyền lại + ghi log XEM mỗi lần). Chọn nhân viên lưu ở ?employee=<id>.
export default async function HrSalaryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations("app.dashboard.hr.salary.page");
  const [{ session, viewer }, sp] = await Promise.all([requireHrDirectoryPage(), searchParams]);
  const nav = await loadHrNavAccess(session, viewer);
  if (!nav.canSalary) {
    await logHrAccess({ actorUserId: session.user.id, action: "VIEW", section: "SALARY", result: "DENIED" });
    redirect(deniedRedirectHref(MY_WORK_HREF, "hr"));
  }
  const employees = (await loadEmployeeRows(viewer)).map((e) => ({ id: e.id, fullName: e.fullName, code: e.code, status: e.status }));
  const wanted = typeof sp.employee === "string" && isId(sp.employee) ? sp.employee : null;
  const selectedId = wanted && employees.some((e) => e.id === wanted) ? wanted : null;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t("title")}</h1>
        <p className="text-[13px] text-slate-500">{t("subtitle")}</p>
      </div>
      <HrNav access={nav} />
      <SalaryHistoryView employees={employees} selectedId={selectedId} />
    </div>
  );
}
