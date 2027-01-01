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

// Tab 6 "Lương & phúc lợi" của People (OGS-204 → OGS-422): bảng lương toàn công ty + Chính sách + Tỷ lệ BH; ?employee=<id> (bấm 1 dòng /
// link cũ) → lịch sử lương của người đó. Chỉ người có quyền lương (hr.salary — canAccessSalary); không có → ghi log "bị từ chối" rồi về
// Việc của tôi kèm "Không có quyền". Trang KHÔNG gửi số tiền nào: SalaryBoard / SalaryTab tự tải qua action (kiểm quyền lại + ghi log).
export default async function HrSalaryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations("app.dashboard.hr.salary.page");
  const [{ session, viewer }, sp] = await Promise.all([requireHrDirectoryPage(), searchParams]);
  const nav = await loadHrNavAccess(session, viewer);
  if (!nav.canSalary) {
    await logHrAccess({ actorUserId: session.user.id, action: "VIEW", section: "SALARY", result: "DENIED" });
    redirect(deniedRedirectHref(MY_WORK_HREF, "hr"));
  }
  const wanted = typeof sp.employee === "string" && isId(sp.employee) ? sp.employee : null;
  // Chỉ mở được người nằm trong phạm vi người xem (cùng nguồn với danh sách nhân viên).
  const match = wanted ? (await loadEmployeeRows(viewer)).find((e) => e.id === wanted) : undefined;
  const selected = match ? { id: match.id, fullName: match.fullName, code: match.code } : null;
  return (
    <div className="space-y-5">
      <div>
        <p className="text-[13px] text-slate-500">{t("subtitle")}</p>
      </div>
      <HrNav access={nav} />
      <SalaryHistoryView selected={selected} />
    </div>
  );
}
