import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { can } from "@/lib/rbac/can";
import { getUsers } from "@/actions/lookups";
import { getSentNotifications } from "@/actions/notifications";
import { SentNotificationPage } from "@/components/notifications/sent-notification-page";

export default async function SendNotificationPageServer() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  // RBAC: notifications.view = vào trang + xem lịch sử (gửi thì cần notifications.send, enforce ở action).
  if (!(await can(session.user.id, "notifications.view"))) redirect("/calendar");

  const [users, history, canSend] = await Promise.all([
    getUsers(),
    getSentNotifications(),
    can(session.user.id, "notifications.send"),
  ]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <p className="mt-1 text-[14px] text-slate-500">Send and manage notifications</p>
        </div>
      </div>
      <SentNotificationPage users={users} history={history} canSend={canSend} />
    </div>
  );
}
