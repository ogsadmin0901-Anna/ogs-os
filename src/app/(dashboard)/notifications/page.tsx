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
      {/* Điện thoại (OGS-137): tiêu đề đã có ở thanh trên → ẩn tiêu đề to + dòng mô tả. */}
      <div className="hidden md:block">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t("thongBao")}</h1>
        <p className="mt-1 text-[14px] text-slate-500">{t("moiThongBaoCuaBan")}</p>
      </div>
      <NotificationList notifications={notifications} group={group ?? "all"} />
    </div>
  );
}
