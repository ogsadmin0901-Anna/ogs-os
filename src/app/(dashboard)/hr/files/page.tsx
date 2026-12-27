import { redirect } from "next/navigation";
import { HrNav } from "@/components/hr/hr-ui";
import { WorkingFilesTab } from "@/components/working-files/working-files-tab";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { deniedRedirectHref } from "@/lib/rbac/project-gate-model";
import { loadWorkingFiles } from "@/lib/working-files/working-file-server";

// Tab "Working File" của People (OGS-302): bảng link file của Nhân sự (lương, hợp đồng lao động, BHXH…), dùng lại bảng Working link của
// Khách hàng. Chỉ CEO và vai gộp Tài chính & Nhân sự — người khác (kể cả vai Nhân sự riêng, Admin) không thấy tab; mở thẳng link → về Việc
// của tôi kèm "Không có quyền". loadWorkingFiles tự kiểm quyền (null = không có quyền, không đọc dòng nào); action kiểm lại mỗi lượt.
export default async function HrFilesPage() {
  const { session, viewer } = await requireHrDirectoryPage();
  const [nav, data] = await Promise.all([loadHrNavAccess(session, viewer), loadWorkingFiles(session, "hr")]);
  if (!data) redirect(deniedRedirectHref(MY_WORK_HREF, "hr"));
  return (
    <div className="space-y-5">
      <HrNav access={nav} />
      <WorkingFilesTab area="hr" data={data} />
    </div>
  );
}
