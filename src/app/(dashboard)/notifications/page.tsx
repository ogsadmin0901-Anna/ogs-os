import { NotificationList } from "@/components/notifications/notification-list";
import { requireAuth } from "@/lib/require-auth";
import { countUnread, listNotifications } from "@/lib/notifications/notification-server";
import { parsePageFilter } from "@/lib/notifications/notification-model";
import { withTimeout } from "@/lib/with-timeout";
import { getTranslations } from "next-intl/server";

/** OGS-291: quá hạn này vẫn chưa đọc xong → màn lỗi + Thử lại (error.tsx), không đứng mãi ở khung xám. */
const LOAD_TIMEOUT_MS = 15_000;

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getTranslations("app.dashboard.notifications.page");
  const session = await requireAuth();
  // Bộ lọc trên URL: ?type=approve|assign|due|chat|system (OGS-180) hoặc unread (chip "Chưa đọc", OGS-254 — chỉ trang này).
  // Giá trị lạ → coi như Tất cả.
  const raw = (await searchParams).type;
  const { filter, group, unreadOnly } = parsePageFilter(typeof raw === "string" ? raw : null);
  // Số ở chip "Chưa đọc" = tổng chưa đọc thật của mọi nhóm, không phụ thuộc chip đang chọn / 50 dòng đang tải.
  const [notifications, unreadCount] = await withTimeout(
    Promise.all([listNotifications(session.user, { group, unreadOnly }), countUnread(session.user)]),
    LOAD_TIMEOUT_MS,
    "notifications",
  );

  return (
    <div className="space-y-4 animate-fade-in">
      {/* OGS-231: tiêu đề "Thông báo" do khung chung in — trang chỉ giữ dòng mô tả (điện thoại ẩn như OGS-137). OGS-254: bỏ khung hẹp
          ở giữa → mô tả căn trái ngay dưới tiêu đề như Mockup V6.3. */}
      <p data-page-subtitle className="hidden text-[14px] text-slate-500 md:block">
        {t("moTa")}
      </p>
      <NotificationList notifications={notifications} filter={filter} unreadCount={unreadCount} />
    </div>
  );
}
