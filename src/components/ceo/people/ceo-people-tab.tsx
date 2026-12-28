import { getTranslations } from "next-intl/server";
import type { AuthSession } from "@/lib/require-auth";
import type { CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { canUseCeoRadar } from "@/lib/ceo/ceo-access-server";
import { loadPeopleView } from "@/lib/ceo/people-server";
import { currentVnMonth, monthKey } from "@/lib/attendance/attendance-model";
import { loadOtDepartmentOptions } from "@/lib/attendance/ot-server";
import { NoAccessScreen } from "@/components/os/no-access-screen";
import { OtReportPanel } from "@/components/attendance/ot-report-panel";
import { PeopleBodySkeleton, PeopleScreen } from "@/components/ceo/people/people-view";

// Tab 6 «Nhân sự & Năng lực» (OGS-343) — server component: trang /ceo đã chặn người không phải CEO V6.3 + ceo.radar; ở đây kiểm lại
// TRƯỚC khi nạp số (phòng khi tab được gắn ở chỗ khác). Kỳ = bộ chọn kỳ chung ở đầu trang (PeopleHero — page.tsx, ngoài Suspense).
// Dưới bảng «Capacity theo vai trò»: khối «Báo cáo OT» = ĐÚNG màn Báo cáo của trang Chấm công & OT (OtReportPanel, giữ ô Tháng riêng, số
// tải qua /api/v1/attendance/ot/report — quyền cũ OGS-195). Tab CEO chỉ xem: KHÔNG có nút Khoá kỳ (canLock = false).

export async function CeoPeopleTab({ session, period }: { session: AuthSession; period: CeoPeriod }) {
  if (!(await canUseCeoRadar(session))) return <NoAccessScreen />;
  const [data, departments, t] = await Promise.all([
    loadPeopleView(session, period),
    loadOtDepartmentOptions(),
    getTranslations("components.ceo.people.otBlock"),
  ]);
  return (
    <>
      <PeopleScreen data={data} userId={session.user.id} />
      <section className="cp-card" data-people-ot-block>
        <h3>{t("title")}</h3>
        <p className="cp-sub">{t("sub")}</p>
        <OtReportPanel currentPeriod={monthKey(currentVnMonth(new Date()))} departments={departments} canLock={false} />
      </section>
    </>
  );
}

/** Đang tải (Suspense): khung chờ nền sáng, không có số. */
export function CeoPeopleSkeleton({ label }: { label: string }) {
  return <PeopleBodySkeleton label={label} />;
}
