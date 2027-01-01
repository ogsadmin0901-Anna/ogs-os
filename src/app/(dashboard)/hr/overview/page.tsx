import { forbidden } from "next/navigation";
import { HrNav } from "@/components/hr/hr-ui";
import { PeopleHomeBody } from "@/components/people-home/people-home-body";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { canOpenPeopleHomeFor } from "@/lib/hr/people-home";

// Tab 1 "Tổng quan" của khung People (OGS-416): cùng nội dung Trang chủ People (/overview/people — PeopleHomeBody), nằm trong thanh 8
// tab. Cùng luật chặn: vào được khu People (requireHrDirectoryPage) VÀ mở được Trang chủ People (canOpenPeopleHomeFor) — thiếu thì màn
// Không có quyền, kiểm ở máy chủ TRƯỚC khi đọc gì. OGS-417: bộ lọc ?month=&department=&status=; khối Chi phí nhân sự chỉ người có quyền
// lương (khối tự kiểm ở máy chủ).
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function HrOverviewPage({ searchParams }: { searchParams: SearchParams }) {
  const { session, viewer } = await requireHrDirectoryPage();
  if (!(await canOpenPeopleHomeFor(session))) forbidden();
  const [nav, params] = await Promise.all([loadHrNavAccess(session, viewer), searchParams]);
  return (
    <div className="min-w-0 space-y-5">
      <HrNav access={nav} />
      <PeopleHomeBody session={session} searchParams={params} />
    </div>
  );
}
