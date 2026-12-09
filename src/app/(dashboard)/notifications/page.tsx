import { getNotifications } from "@/actions/notifications";
import { NotificationList } from "@/components/notifications/notification-list";

export default async function NotificationsPage() {
  const notifications = await getNotifications();

  return (
    <div className="mx-auto max-w-2xl space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Thông báo</h1>
        <p className="mt-1 text-[14px] text-slate-500">Mọi thông báo của bạn</p>
      </div>
      <NotificationList notifications={notifications} />
    </div>
  );
}
