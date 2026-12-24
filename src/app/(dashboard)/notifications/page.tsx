import { getNotifications } from "@/actions/notifications";
import { NotificationList } from "@/components/notifications/notification-list";
import { parseGroupParam } from "@/lib/notifications/notification-model";
import { getTranslations } from "next-intl/server";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations("app.dashboard.notifications.page");
  // Bộ lọc nhóm (OGS-180) nằm trên URL: ?type=approve|assign|due|chat|system. Giá trị lạ → coi như Tất cả.
  const raw = (await searchParams).type;
  const parsed = parseGroupParam(typeof raw === "string" ? raw : null);
  const group = parsed.ok ? parsed.group : null;
  const notifications = await getNotifications(group);

  return (
    <div className="mx-auto max-w-2xl space-y-6 animate-fade-in">
      {/* OGS-231: tiêu đề "Thông báo" do khung chung in — trang chỉ giữ dòng mô tả (điện thoại ẩn như OGS-137). */}
      <p data-page-subtitle className="hidden text-[14px] text-slate-500 md:block">
        {t("moiThongBaoCuaBan")}
      </p>
      <NotificationList notifications={notifications} group={group ?? "all"} />
    </div>
  );
}
