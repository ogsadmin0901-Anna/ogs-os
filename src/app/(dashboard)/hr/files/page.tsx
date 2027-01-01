import { redirect } from "next/navigation";
import { HrNav } from "@/components/hr/hr-ui";
import { PeopleWorkingFilesTab } from "@/components/hr/people-working-files-tab";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { deniedRedirectHref } from "@/lib/rbac/project-gate-model";
import { loadPeopleWorkingFiles } from "@/lib/working-files/working-file-server";

// Tab "Working File" của People (OGS-302 → OGS-424 People Studio V1 · Tab 8): bảng Working File kiểu FIN (6 cột Name | URL | Type | Source |
// Status | Created date, không Brand). Chỉ CEO và vai gộp Tài chính & Nhân sự — người khác (kể cả vai Nhân sự riêng, Admin) không thấy tab;
// mở thẳng link → về Việc của tôi kèm "Không có quyền". loadPeopleWorkingFiles tự kiểm quyền (null = không có quyền, không đọc dòng nào) và
// bỏ file Lương khi người xem không có quyền xem lương; action kiểm lại mỗi lượt, theo từng file.
export default async function HrFilesPage() {
  const { session, viewer } = await requireHrDirectoryPage();
  const [nav, data] = await Promise.all([loadHrNavAccess(session, viewer), loadPeopleWorkingFiles(session)]);
  if (!data) redirect(deniedRedirectHref(MY_WORK_HREF, "hr"));
  return (
    <div className="space-y-5">
      <HrNav access={nav} />
      <PeopleWorkingFilesTab data={data} />
    </div>
  );
}
