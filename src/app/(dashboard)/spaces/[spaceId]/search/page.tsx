import { redirect } from "next/navigation";
import { getSpace } from "@/actions/spaces";
import { JqlSearch } from "@/components/spaces/jql-search";
import { getTranslations } from "next-intl/server";
import { isProjectSpaceType, searchRedirectHref } from "@/lib/space-work-filter";

export default async function SearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.search.page");
  const [{ spaceId }, sp] = await Promise.all([params, searchParams]);
  const space = await getSpace(spaceId);
  // OGS-284: space loại Dự án không còn tab Tìm kiếm — link cũ về tab Danh sách, giữ chữ đang tìm (?q= / ?query= / ?search=).
  // Space CRM vẫn dùng trang tìm kiếm JQL này.
  if (space && isProjectSpaceType(space.type)) redirect(searchRedirectHref(spaceId, sp));
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{t("advancedSearch")}</h1>
        <p className="text-[13px] text-slate-500 mt-1">{t("queryWorkItemsWithJQL")}</p>
      </div>
      <JqlSearch spaceId={spaceId} spaceKey={space?.key ?? "TASK"} />
    </div>
  );
}
