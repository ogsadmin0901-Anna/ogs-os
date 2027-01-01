import { cookies } from "next/headers";
import { HrNav } from "@/components/hr/hr-ui";
import { PeopleWorkTab } from "@/components/hr/people-work-tab";
import { loadHrNavAccess, requireHrDirectoryPage } from "@/lib/hr/access";
import { vnYmd } from "@/lib/calendar-time";
import { PEOPLE_WORK_PREFS_COOKIE, canEditPeopleWork, cleanPeopleWorkAnchor, parsePeopleWorkPrefs } from "@/lib/hr/people-work-model";
import { loadPeopleWork } from "@/lib/hr/people-work-server";

// Tab 2 "Công việc" của khung People (OGS-418, thay ô trống "Đang làm" của OGS-416). Cổng vào giữ nguyên: requireHrDirectoryPage (ai vào được
// khu People đều thấy tab). Dữ liệu = việc khối Nhân sự người xem đọc được (people-work-server.ts) — cùng dòng việc với Việc của tôi, không có
// bảng việc riêng. Kỳ + chế độ xem lấy từ cookie riêng của tab; ?date= = ngày mốc (mặc định hôm nay).
export default async function HrWorkPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ session, viewer }, sp] = await Promise.all([requireHrDirectoryPage(), searchParams]);
  const now = new Date();
  const date = Array.isArray(sp.date) ? sp.date[0] : sp.date;
  const prefs = parsePeopleWorkPrefs((await cookies()).get(PEOPLE_WORK_PREFS_COOKIE)?.value);
  const [nav, work] = await Promise.all([
    loadHrNavAccess(session, viewer),
    loadPeopleWork(session, { view: prefs.view, anchor: cleanPeopleWorkAnchor(date, vnYmd(now)), now }),
  ]);
  return (
    <div className="min-w-0 space-y-5">
      <HrNav access={nav} />
      <PeopleWorkTab initial={work} prefs={prefs} canEdit={canEditPeopleWork(session.user.role)} />
    </div>
  );
}
