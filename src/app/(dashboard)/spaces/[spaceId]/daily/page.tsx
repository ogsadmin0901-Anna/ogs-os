import { redirect } from "next/navigation";
import { dailyRedirectHref } from "@/lib/backlog-filter";

// Tab Daily (OGS-20): bảng việc hằng ngày của space — Story / Task / Bug chưa xong + xong hôm nay, sắp theo hạn.
// OGS-283: tab đã ẩn khỏi mọi space (src/lib/space-menu-model.ts), gộp vào Backlog với chip "Của tôi" — mở thẳng đường dẫn cũ thì
// chuyển về Backlog lọc Người phụ trách = tôi (giữ ?manager= nếu link cũ có). Giữ nguyên SpaceDaily (src/components/spaces/space-daily.tsx)
// và luật chọn / sắp (src/lib/daily-view-model.ts) để bật lại sau: khôi phục trang này theo lịch sử git (trước OGS-283) + thêm mục vào bộ tab.
export default async function SpaceDailyPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ spaceId }, sp] = await Promise.all([params, searchParams]);
  redirect(dailyRedirectHref(spaceId, sp));
}
