import { getTranslations } from "next-intl/server";
import { actionErrorMessage } from "@/lib/action-error";
import { localizeServerError } from "@/i18n/server-errors.server";
import { allWorkPageSession } from "@/lib/all-work/all-work-access";
import { parseAllWorkQuery, type RawSearchParams } from "@/lib/all-work/all-work-model";
import { loadAllWorkOptions, loadAllWorkPage } from "@/lib/all-work/all-work-queries";
import { AllWorkView } from "@/components/all-work/all-work-view";

// "Tất cả việc" (OGS-141): mọi việc của công ty ở mọi không gian — chỉ Admin hệ thống / vai trò có quyền "Xem tất cả việc" (CEO).
// Máy chủ kiểm quyền TRƯỚC khi nạp gì; không có quyền → về Việc của tôi. Bộ lọc đọc từ URL (thẻ "Việc chưa gán người" ở Tổng quan CEO
// mở thẳng /all-work?assignee=none). Đang tải: loading.tsx.

export default async function AllWorkPage({ searchParams }: { searchParams: Promise<RawSearchParams> }) {
  const session = await allWorkPageSession();
  const t = await getTranslations("app.dashboard.allWork.page");
  const query = parseAllWorkQuery(await searchParams);
  const [page, options] = await Promise.all([
    loadAllWorkPage(session, query, 0)
      .then((p) => ({ page: p, error: null }))
      .catch((err: unknown) => {
        console.error("[all-work] tải danh sách thất bại:", err);
        return { page: null, error: actionErrorMessage(err, t("khongTaiDuoc")) };
      }),
    loadAllWorkOptions(session).catch((err: unknown) => {
      console.error("[all-work] tải lựa chọn bộ lọc thất bại:", err);
      return { assignees: [], customers: [], projects: [], spaces: [], freelancers: [] };
    }),
  ]);
  const error = page.error ? await localizeServerError(page.error) : null;

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-slate-600">{t("moTa")}</p>
      <AllWorkView initialQuery={query} initialPage={page.page} initialError={error} options={options} />
    </div>
  );
}
